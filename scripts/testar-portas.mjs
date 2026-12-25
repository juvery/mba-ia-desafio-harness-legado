// Testa a disputa de portas entre cópias, com subidas de verdade em duas cópias temporárias que preferem o mesmo par.
// Rode sempre que mexer em scripts/subir.mjs, scripts/derrubar.mjs ou scripts/lib/. Precisa do Docker e leva um ou dois minutos.
//   node scripts/testar-portas.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as esperar } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import { copiarArquivos } from './lib/arvore.mjs'
import { executar, exigirDocker, hashDaCopia, principal } from './lib/copia.mjs'
import { HOST, portaPreferida, reservarPar } from './lib/portas.mjs'

function rodar(copia, script, ...args) {
  const processo = spawn(process.execPath, [path.join('scripts', script), ...args], { cwd: copia, stdio: ['ignore', 'pipe', 'pipe'] })
  let saida = ''
  processo.stdout.on('data', (p) => (saida += p))
  processo.stderr.on('data', (p) => (saida += p))
  const fim = new Promise((resolve) => processo.on('close', (codigo, sinal) => resolve({ codigo, sinal, saida, api: saida.match(/API: +(\S+)/)?.[1], front: saida.match(/Front: +(\S+)/)?.[1] })))
  return { processo, fim }
}

async function subir(copia) {
  const r = await rodar(copia, 'subir.mjs').fim
  assert.equal(r.codigo, 0, r.saida)
  return { ...r, copia }
}
const derrubar = (copia, ...args) => rodar(copia, 'derrubar.mjs', ...args).fim

/** Um grupo por serviço: o tsx watch e o filho dele contam como um. */
function servicosDe(copia) {
  const linhas = executar('ps', ['axww', '-o', 'pgid=', '-o', 'args=']).saida.split('\n')
  return new Set(linhas.filter((l) => l.includes(`copia-balcao-${hashDaCopia(copia)}`)).map((l) => l.trim().split(/\s+/)[0])).size
}

async function chamar({ api }, metodo, caminho, corpo, token) {
  const r = await fetch(`${api}/api${caminho}`, { method: metodo, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: corpo && JSON.stringify(corpo) })
  assert.ok(r.ok, `${metodo} ${caminho}: ${r.status}`)
  return r.json()
}

/** O front aponta para a API da própria cópia, e o worker dela tria um chamado que a outra não vê. */
async function conferirCopia(copia, outra) {
  const config = await (await fetch(`${copia.front}/src/config/env.ts`)).text()
  assert.ok(config.includes(copia.api), `o front ${copia.front} não aponta para ${copia.api}`)
  const conta = { email: 'cliente@balcao.dev', password: 'Cliente@123' }
  const { token } = await chamar(copia, 'POST', '/auth/login', conta)
  const { id } = await chamar(copia, 'POST', '/tickets', { title: 'Fatura em dobro, urgente', description: 'Paguei duas vezes a mesma fatura.' }, token)
  let chamado
  for (let i = 0; i < 75 && chamado?.triageStatus !== 'done'; i++) {
    await esperar(200)
    chamado = await chamar(copia, 'GET', `/tickets/${id}`, undefined, token)
  }
  assert.equal(chamado.triageStatus, 'done', `chamado não triado em ${copia.copia}`)
  if (!outra) return
  const naOutra = await chamar(outra, 'POST', '/auth/login', conta)
  assert.ok(!JSON.stringify(await chamar(outra, 'GET', '/tickets', undefined, naOutra.token)).includes(id), 'chamado de uma cópia apareceu na outra')
}

/** Serviço de fora que toma a porta `chave` assim que a subida a escolhe, ou seja, assim que grava api/.env. */
function intruso(copia, chave, vezes) {
  const arquivo = path.join(copia, 'api/.env')
  const portaDe = () => {
    const env = fs.existsSync(arquivo) ? parseEnv(fs.readFileSync(arquivo, 'utf8')) : {}
    return Number(chave === 'WEB_PORT' ? env.WEB_ORIGIN?.split(':').at(-1) : env.PORT)
  }
  fs.rmSync(arquivo, { force: true })
  const servidores = new Map()
  const vigia = setInterval(() => {
    const porta = portaDe()
    if (!porta || servidores.has(porta) || servidores.size >= vezes) return
    const servidor = http.createServer((_, resposta) => resposta.end('de fora'))
    servidores.set(porta, servidor)
    servidor.on('error', () => servidores.delete(porta)).listen(porta, HOST)
  }, 5)
  return {
    portas: () => [...servidores.keys()],
    async conferir() {
      for (const porta of servidores.keys()) assert.equal(await (await fetch(`http://${HOST}:${porta}/api/health`)).text(), 'de fora')
    },
    sair() {
      clearInterval(vigia)
      for (const servidor of servidores.values()) servidor.close().closeAllConnections()
    },
  }
}

const cenarios = {
  async 'reserva: exclusiva entre processos, e solta quando o dono morre com kill -9'({ preferida }) {
    const codigo = `import { reservarPar } from ${JSON.stringify(path.join(import.meta.dirname, 'lib/portas.mjs'))}; console.log((await reservarPar({ preferida: ${preferida} })).api); setInterval(() => {}, 1000)`
    const donos = Array.from({ length: 4 }, () => spawn(process.execPath, ['--input-type=module', '-e', codigo], { stdio: ['ignore', 'pipe', 'inherit'] }))
    try {
      const pares = await Promise.all(donos.map((d) => new Promise((resolve) => d.stdout.once('data', (p) => resolve(Number(p))))))
      assert.equal(new Set(pares).size, 4, `pares repetidos: ${pares}`)
      assert.ok(pares.includes(preferida))
      const dono = donos[pares.indexOf(preferida)]
      dono.kill('SIGKILL')
      await new Promise((resolve) => dono.once('close', resolve))
      const nova = await reservarPar({ preferida })
      await nova.liberar()
      assert.equal(nova.api, preferida)
    } finally {
      for (const d of donos) d.kill('SIGKILL')
    }
  },

  async 'duas subidas ao mesmo tempo: quatro portas, cada cópia com o que é seu'({ copias, preferida }) {
    const [a, b] = await Promise.all(copias.map(subir))
    console.log(`        A: ${a.front} ${a.api}   B: ${b.front} ${b.api}`)
    assert.equal(new Set([a.front, a.api, b.front, b.api]).size, 4)
    assert.ok([a.api, b.api].includes(`http://localhost:${preferida}`), 'nenhuma das duas ficou com o par disputado')
    await Promise.all([conferirCopia(a, b), conferirCopia(b, a)])
    assert.equal((await derrubar(a.copia)).codigo, 0)
    await assert.rejects(fetch(`${a.api}/api/health`))
    await conferirCopia(b)
    const deNovo = await subir(a.copia)
    assert.equal(deNovo.api, a.api, 'a cópia não reaproveitou as portas salvas')
    await conferirCopia(deNovo, b)
  },

  async 'serviço de fora ocupa uma porta no meio da subida: outro par, e ele continua no ar'({ copias: [a] }) {
    for (const chave of ['PORT', 'WEB_PORT']) {
      const deFora = intruso(a, chave, 1)
      try {
        const r = await subir(a)
        assert.equal(deFora.portas().length, 1)
        assert.match(r.saida, /tentando outro par/)
        assert.ok(![r.api, r.front].some((url) => url.endsWith(`:${deFora.portas()[0]}`)))
        await deFora.conferir()
        await conferirCopia(r)
        assert.equal(servicosDe(a), 3, 'devia haver uma API, um worker e um front')
      } finally {
        deFora.sair()
      }
    }
  },

  async 'todas as tentativas perdidas: código 1, com o serviço e o log'({ copias: [a] }) {
    const deFora = intruso(a, 'PORT', Infinity)
    try {
      const { codigo, saida } = await rodar(a, 'subir.mjs').fim
      assert.equal(codigo, 1)
      assert.match(saida, /Desisti depois de 5 pares de portas\. api: .*\.balcao\/logs\/api\.log/s)
      assert.equal(servicosDe(a), 0)
      assert.equal(deFora.portas().length, 5)
      await deFora.conferir()
    } finally {
      deFora.sair()
    }
  },

  async 'subida interrompida: a seguinte funciona'({ copias: [a, b] }) {
    for (const sinal of ['SIGTERM', 'SIGKILL']) {
      fs.rmSync(path.join(a, 'api/.env'), { force: true })
      const { processo, fim } = rodar(a, 'subir.mjs')
      while (servicosDe(a) < 3 && processo.exitCode === null) await esperar(20)
      processo.kill(sinal)
      const r = await fim
      if (sinal === 'SIGTERM') {
        assert.equal(r.codigo, 143, r.saida)
        assert.equal(servicosDe(a), 0, 'a subida interrompida deixou processo no ar')
      } else {
        assert.equal(r.sinal, 'SIGKILL')
      }
    }
    await derrubar(b)
    const [deA, deB] = await Promise.all([a, b].map(subir))
    assert.equal(servicosDe(a), 3)
    await Promise.all([conferirCopia(deA, deB), conferirCopia(deB, deA)])
  },
}

/** Dois caminhos com o mesmo par preferido. */
function caminhosQueDisputam(pasta) {
  const vistos = new Map()
  for (let i = 0; ; i++) {
    const caminho = path.join(pasta, `copia-${i}`)
    const porta = portaPreferida(hashDaCopia(caminho))
    if (vistos.has(porta)) return { copias: [vistos.get(porta), caminho], preferida: porta }
    vistos.set(porta, caminho)
  }
}

await principal(async () => {
  exigirDocker()
  const pasta = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'balcao-portas-')))
  const contexto = caminhosQueDisputam(pasta)
  const limpar = async () => {
    for (const copia of contexto.copias) if (fs.existsSync(copia)) await derrubar(copia, '--apagar-dados')
    fs.rmSync(pasta, { recursive: true, force: true })
  }
  for (const sinal of ['SIGINT', 'SIGTERM']) process.once(sinal, () => limpar().finally(() => process.exit(1)))
  try {
    contexto.copias.forEach(copiarArquivos)
    for (const [nome, cenario] of Object.entries(cenarios)) {
      const inicio = performance.now()
      try {
        await cenario(contexto)
      } catch (erro) {
        console.log(`FALHOU  ${nome}\n${String(erro.stack).replace(/^/gm, '          ')}`)
        process.exitCode = 1
        return
      }
      console.log(`ok      ${nome} (${((performance.now() - inicio) / 1000).toFixed(1)}s)`)
    }
  } finally {
    await limpar()
  }
})
