// Sobe esta cópia do Balcão: Postgres, API, worker e front. Pode rodar de novo com tudo no ar.
//   node scripts/subir.mjs
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as esperar } from 'node:timers/promises'
import { parseEnv, stripVTControlCharacters } from 'node:util'
import { ANEXOS, compose, encerrarProcessos, ErroDeAmbiente, ESTADO, executar, exigirDocker, exigirNode, LOGS, MARCA, PORTA_PREFERIDA, principal, PROJETO, RAIZ } from './lib/copia.mjs'
import { HOST, reservarPar } from './lib/portas.mjs'

const TENTATIVAS = 5
const PORTAS_SALVAS = path.join(ESTADO, 'portas.json')
const naRaiz = (...partes) => path.join(RAIZ, ...partes)
const passo = (texto) => console.log(`- ${texto}`)

/** Outro processo ficou com a porta entre a escolha e a subida do serviço: cabe tentar outro par. */
class PortaPerdida extends ErroDeAmbiente {}

const lerLog = (nome) => stripVTControlCharacters(fs.readFileSync(path.join(LOGS, `${nome}.log`), 'utf8'))
const fimDoLog = (nome, linhas = 25) => lerLog(nome).trimEnd().split('\n').slice(-linhas).join('\n')

let interrompida = false
const emAndamento = new Set()

/** Ctrl+C ou kill no meio da subida: nenhum processo dela fica para trás. O Postgres fica, como numa subida que falha: ele pode ser de antes. A reserva das portas cai com o processo. */
function encerrarSeInterromper() {
  for (const [sinal, codigo] of [['SIGHUP', 129], ['SIGINT', 130], ['SIGTERM', 143]]) {
    process.once(sinal, async () => {
      interrompida = true
      for (const processo of emAndamento) processo.kill()
      await encerrarProcessos()
      console.error(`\nSubida interrompida (${sinal}). O Postgres desta cópia pode ter ficado no ar: para derrubar, rode node scripts/derrubar.mjs`)
      process.exit(codigo)
    })
  }
}

/** Roda um comando até o fim, com a saída num log, e só mostra a saída se ele falhar. */
function rodar(nome, comando, args, opcoes = {}) {
  if (interrompida) return Promise.reject(new ErroDeAmbiente('subida interrompida'))
  const log = fs.openSync(path.join(LOGS, `${nome}.log`), 'w')
  return new Promise((resolve, reject) => {
    const falhou = (motivo) => reject(new ErroDeAmbiente(`${nome}: ${motivo}\n${fimDoLog(nome)}`))
    const processo = spawn(comando, args, { cwd: RAIZ, stdio: ['ignore', log, log], ...opcoes })
    emAndamento.add(processo)
    processo.on('exit', () => emAndamento.delete(processo))
    processo.on('error', (erro) => falhou(erro.message))
    processo.on('close', (codigo) => (codigo === 0 ? resolve() : falhou(`saiu com código ${codigo}`)))
  }).finally(() => fs.closeSync(log))
}

const resumo = (...arquivos) => {
  const hash = crypto.createHash('sha256').update(`${process.version} ${process.platform} ${process.arch}`)
  for (const arquivo of arquivos) hash.update(fs.readFileSync(naRaiz(arquivo)))
  return hash.digest('hex')
}

/** Só refaz o trabalho quando os arquivos de que ele depende mudaram. */
async function seMudou(carimbo, valor, fazer) {
  const arquivo = naRaiz(carimbo)
  if (fs.existsSync(arquivo) && fs.readFileSync(arquivo, 'utf8') === valor) return
  await fazer()
  fs.writeFileSync(arquivo, valor)
}

async function instalar(pacote) {
  const nome = pacote === '.' ? 'raiz' : pacote
  // npm ci respeita o lockfile como está. --include=dev: a subida e os gates usam as dependências de desenvolvimento
  // mesmo com NODE_ENV=production no terminal.
  await seMudou(path.join(pacote, 'node_modules/.balcao-carimbo'), resumo(path.join(pacote, 'package-lock.json')), () =>
    rodar(`npm-${nome}`, 'npm', ['ci', '--include=dev', '--no-audit', '--no-fund'], { cwd: naRaiz(pacote) }),
  )
}

const PRISMA = naRaiz('api/node_modules/prisma/build/index.js')
const TSX = naRaiz('api/node_modules/tsx/dist/cli.mjs')
const VITE = naRaiz('web/node_modules/vite/bin/vite.js')

async function instalarApi() {
  await instalar('api')
  await seMudou('api/node_modules/.balcao-prisma', resumo('api/package-lock.json', 'api/prisma/schema.prisma'), () =>
    rodar('prisma-generate', process.execPath, [PRISMA, 'generate'], { cwd: naRaiz('api') }),
  )
}

async function subirBanco() {
  await rodar('postgres', 'docker', compose('up', '-d', '--wait'))
  const { ok, saida, erro } = executar('docker', compose('port', 'db', '5432'))
  const porta = Number(saida.split(':').at(-1))
  if (!ok || !porta) throw new ErroDeAmbiente(`O Docker não informou a porta do Postgres. ${erro}`)
  return porta
}

function portaSalva() {
  if (!fs.existsSync(PORTAS_SALVAS)) return undefined
  const salvas = JSON.parse(fs.readFileSync(PORTAS_SALVAS, 'utf8'))
  // Pasta copiada com cp leva o estado da original junto: as portas dela não valem aqui.
  return salvas.raiz === RAIZ ? salvas.api : undefined
}

function gravarEnv(arquivo, comentario, valores) {
  const aspas = (v) => (/^[\w./:@-]*$/.test(v) ? v : v.includes("'") ? `"${v}"` : `'${v}'`)
  fs.writeFileSync(naRaiz(arquivo), `# ${comentario}\n${Object.entries(valores).map(([k, v]) => `${k}=${aspas(String(v))}\n`).join('')}`)
}

function configurar(portas, banco) {
  const atual = fs.existsSync(naRaiz('api/.env')) ? parseEnv(fs.readFileSync(naRaiz('api/.env'), 'utf8')) : {}
  const api = {
    DATABASE_URL: `${banco}/balcao`,
    DATABASE_URL_TEST: `${banco}/balcao_test`,
    HOST,
    PORT: portas.api,
    WEB_ORIGIN: `http://localhost:${portas.web}`,
    UPLOAD_DIR: ANEXOS,
    JWT_SECRET: atual.JWT_SECRET || 'dev-secret',
    AI_MODE: atual.AI_MODE || 'fake',
    OPENAI_API_KEY: atual.OPENAI_API_KEY || '',
    TRIAGE_INTERVAL_MS: atual.TRIAGE_INTERVAL_MS || '2000',
  }
  const web = { VITE_API_URL: `http://localhost:${portas.api}`, WEB_HOST: HOST, WEB_PORT: portas.web }
  gravarEnv('api/.env', 'Gravado por scripts/subir.mjs. Mudança em AI_MODE, OPENAI_API_KEY, JWT_SECRET e TRIAGE_INTERVAL_MS é preservada.', api)
  gravarEnv('web/.env.local', 'Gravado por scripts/subir.mjs.', web)
  // Vão também no ambiente do processo: variável exportada no terminal ganha do arquivo .env e apontaria para outro lugar.
  const texto = (valores) => Object.fromEntries(Object.entries(valores).map(([k, v]) => [k, String(v)]))
  return { api: { ...process.env, ...texto(api) }, web: { ...process.env, ...texto(web) } }
}

function iniciar(nome, pasta, args, env) {
  if (interrompida) throw new ErroDeAmbiente('subida interrompida')
  const log = fs.openSync(path.join(LOGS, `${nome}.log`), 'w')
  const processo = spawn(process.execPath, args, { cwd: naRaiz(pasta), env, detached: true, stdio: ['ignore', log, log] })
  fs.closeSync(log)
  const servico = { nome, processo, saiu: false }
  processo.on('exit', () => (servico.saiu = true))
  processo.on('error', () => (servico.saiu = true))
  processo.unref()
  return servico
}

/**
 * Espera o serviço dizer, no log desta tentativa, que está no ar, e só então confere o endereço. A resposta HTTP sozinha
 * não prova nada: pode ser de outro processo na mesma porta.
 */
async function aguardar(servico, { sinal, porta, url }, segundos = 60) {
  // performance.now(), e não Date.now(): no WSL o relógio de parede às vezes salta, e a espera acabaria antes ou depois da hora.
  const limite = performance.now() + segundos * 1000
  const responde = async () => !url || (await fetch(url, { signal: AbortSignal.timeout(5000) })).ok
  while (performance.now() < limite) {
    // Lido antes do log: o que o serviço escreveu ao sair já está lá.
    const { saiu } = servico
    const log = lerLog(servico.nome)
    // O tsx watch continua vivo quando a API cai, então a porta perdida aparece no log, e não na saída do processo.
    if (porta && log.includes('already in use')) {
      throw new PortaPerdida(`${servico.nome}: outro processo ocupou a porta ${porta}. Fim de .balcao/logs/${servico.nome}.log:\n${fimDoLog(servico.nome)}`)
    }
    if (saiu) break
    if (sinal.test(log) && (await responde().catch(() => false))) return
    await esperar(200)
  }
  throw new ErroDeAmbiente(`${servico.nome} ${servico.saiu ? 'encerrou ao subir' : `não respondeu em ${segundos}s`}. Fim de .balcao/logs/${servico.nome}.log:\n${fimDoLog(servico.nome)}`)
}

async function iniciarServicos(portas, env) {
  const observar = [TSX, 'watch', '--clear-screen=false']
  const api = iniciar('api', 'api', [...observar, 'src/main.ts', MARCA], env.api)
  const worker = iniciar('worker', 'api', [...observar, 'src/jobs/triage-worker.ts', MARCA], env.api)
  const front = iniciar('front', 'web', [VITE, '--clearScreen', 'false', '--', MARCA], env.web)
  await Promise.all([
    aguardar(api, { sinal: new RegExp(`^API no ar na porta ${portas.api}$`, 'm'), porta: portas.api, url: `http://${HOST}:${portas.api}/api/health` }),
    aguardar(front, { sinal: new RegExp(`Local:\\s+http://\\S+:${portas.web}/`), porta: portas.web, url: `http://${HOST}:${portas.web}/` }),
    aguardar(worker, { sinal: /^worker de triagem rodando/m }),
  ])
}

/** Sobe os três serviços num par de portas só desta cópia. Se alguém de fora ocupar uma delas no caminho, tenta outro par. */
async function subirServicos(banco) {
  const perdidos = new Set()
  for (let tentativa = 1; ; tentativa++) {
    const portas = await reservarPar({ salva: portaSalva(), preferida: PORTA_PREFERIDA, evitar: perdidos })
    if (!portas) throw new ErroDeAmbiente(`Não achei duas portas livres a partir da ${PORTA_PREFERIDA}`)
    try {
      const env = configurar(portas, banco)
      await iniciarServicos(portas, env)
      fs.writeFileSync(PORTAS_SALVAS, JSON.stringify({ raiz: RAIZ, api: portas.api, web: portas.web }))
      return { portas, env }
    } catch (erro) {
      await encerrarProcessos()
      if (!(erro instanceof PortaPerdida)) throw erro
      if (tentativa === TENTATIVAS) throw new ErroDeAmbiente(`Desisti depois de ${TENTATIVAS} pares de portas. ${erro.message}`)
      perdidos.add(portas.api)
      passo(`outro processo ocupou uma das portas ${portas.api} e ${portas.web}: tentando outro par`)
    } finally {
      await portas.liberar()
    }
  }
}

function ativarHook() {
  const topo = executar('git', ['rev-parse', '--show-toplevel'])
  if (!topo.ok || fs.realpathSync(topo.saida) !== RAIZ) return 'não ativado: esta pasta não é a raiz de um repositório Git'
  // Caminho relativo: a configuração é dividida entre as worktrees, e cada uma usa o hook da sua própria pasta.
  const { ok, erro } = executar('git', ['config', '--local', 'core.hooksPath', '.githooks'])
  if (!ok) throw new ErroDeAmbiente(`Não foi possível ativar o hook: ${erro}`)
  return '.githooks/pre-commit, ativo'
}

await principal(async () => {
  exigirNode()
  exigirDocker()
  encerrarSeInterromper()
  fs.mkdirSync(LOGS, { recursive: true })
  fs.mkdirSync(ANEXOS, { recursive: true })

  if ((await encerrarProcessos()) > 0) passo('processos da subida anterior desta cópia encerrados')
  passo('instalando dependências e subindo o Postgres')
  // allSettled: se um falhar, os outros terminam antes de a subida sair.
  const etapas = await Promise.allSettled([subirBanco(), instalar('.'), instalarApi(), instalar('web')])
  const falhas = etapas.filter((e) => e.status === 'rejected').map((e) => e.reason.message)
  if (falhas.length > 0) throw new ErroDeAmbiente(falhas.join('\n\n'))
  const banco = `postgresql://balcao:balcao@${HOST}:${etapas[0].value}`

  // Antes das portas: migrations e seed só precisam do banco, e assim rodam uma vez só mesmo que o par mude.
  passo('aplicando migrations e seed')
  const comBanco = { cwd: naRaiz('api'), env: { ...process.env, DATABASE_URL: `${banco}/balcao` } }
  await rodar('migrations', process.execPath, [PRISMA, 'migrate', 'deploy'], comBanco)
  await rodar('seed', process.execPath, [TSX, 'prisma/seed.ts'], comBanco)
  const hook = ativarHook()

  passo('subindo API, worker e front')
  const { portas, env } = await subirServicos(banco)

  console.log(`
Balcão no ar nesta cópia (${PROJETO})

  Front:   http://localhost:${portas.web}
  API:     http://localhost:${portas.api}
  Banco:   ${env.api.DATABASE_URL}
  Anexos:  ${ANEXOS}
  Worker:  no ar, IA em modo ${env.api.AI_MODE === 'openai' ? 'openai' : 'fake'}
  Logs:    ${LOGS}
  Hook:    ${hook}

Derrubar: node scripts/derrubar.mjs`)
})
