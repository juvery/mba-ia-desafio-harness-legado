// Testa os gates: planta cada violação de gates/casos.mjs numa árvore à parte e confere a linha da regra.
// Rode sempre que mexer em scripts/gates*, eslint.config.mjs, tsconfig.json ou knip.json.
//   node scripts/testar-gates.mjs        todas as regras
//   node scripts/testar-gates.mjs G5     só uma
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CASOS } from './gates/casos.mjs'
import { arvoreDeTrabalho } from './lib/arvore.mjs'
import { ESTADO, executar, principal, RAIZ } from './lib/copia.mjs'

// Um gate que trava também é um gate que não funciona. O limite tem folga: com a máquina ocupada, um caso já passou de um minuto.
const LIMITE_EM_MINUTOS = 3

function rodarGates(pasta, regra) {
  return new Promise((resolve) => {
    const processo = spawn(process.execPath, [path.join(import.meta.dirname, 'gates.mjs'), '--raiz', pasta, '--so', regra], { stdio: ['ignore', 'pipe', 'pipe'], timeout: LIMITE_EM_MINUTOS * 60_000 })
    let saida = ''
    processo.stdout.on('data', (p) => (saida += p))
    processo.stderr.on('data', (p) => (saida += p))
    processo.on('close', (codigo, sinal) => resolve({ codigo, saida: sinal ? `${saida}não terminou em ${LIMITE_EM_MINUTOS} minutos` : saida }))
  })
}

const daRegra = (linhas, regra, cita) => linhas.filter((linha) => linha.startsWith(`${regra} ${cita} `))

/** Confere a lista final inteira: cada trecho esperado numa linha só sua, e nenhuma linha a mais. */
function listaCerta(linhas, espera) {
  const total = espera.reduce((soma, { diz }) => soma + diz.length, 0)
  const achados = linhas.filter((linha) => /^G\d+ /.test(linha)).length
  return achados === total && espera.every(({ regra, cita, diz }) => {
    const minhas = daRegra(linhas, regra, cita)
    return minhas.length === diz.length && diz.every((trecho) => minhas.filter((linha) => linha.includes(trecho)).length === 1)
  })
}

/** O que o .gitignore esconde some do commit e do hook: só pode ser o que é instalado ou gerado. */
function ignoradosCertos(ignorados) {
  const errados = Object.entries(ignorados).filter(([arquivo, sim]) => executar('git', ['check-ignore', '-q', '--no-index', arquivo]).ok !== sim)
  return { certo: errados.length === 0, saida: errados.map(([arquivo, sim]) => `${arquivo} ${sim ? 'devia' : 'não devia'} ser ignorado`).join('\n') }
}

async function testar(caso) {
  if (caso.ignorados) return ignoradosCertos(caso.ignorados)
  if (caso.confere) {
    const problemas = await caso.confere(LIMITE_EM_MINUTOS * 60_000)
    return { certo: problemas.length === 0, saida: problemas.join('\n') }
  }
  const pasta = arvoreDeTrabalho()
  try {
    for (const [arquivo, codigo] of Object.entries(caso.arquivos ?? {})) {
      fs.mkdirSync(path.dirname(path.join(pasta, arquivo)), { recursive: true })
      fs.writeFileSync(path.join(pasta, arquivo), codigo)
    }
    for (const [arquivo, texto] of Object.entries(caso.acrescenta ?? {})) fs.appendFileSync(path.join(pasta, arquivo), texto)
    if (caso.patch) {
      // Com o teto, o Git não enxerga o repositório em volta e aplica o patch a partir desta pasta.
      const { ok, erro } = executar('git', ['apply', path.join(RAIZ, 'exemplos-de-violacao', caso.patch)], { cwd: pasta, env: { ...process.env, GIT_CEILING_DIRECTORIES: ESTADO } })
      if (!ok) return { certo: false, saida: erro }
    }
    if (caso.dependencia) {
      const [pacote, grupo, nome] = caso.dependencia
      const arquivo = path.join(pasta, pacote, 'package.json')
      const conteudo = JSON.parse(fs.readFileSync(arquivo, 'utf8'))
      conteudo[grupo] = { ...conteudo[grupo], [nome]: '1.0.0' }
      fs.writeFileSync(arquivo, JSON.stringify(conteudo, null, 2))
    }
    const { codigo, saida } = await rodarGates(pasta, caso.so ?? caso.regra)
    const linhas = saida.split('\n')
    if (caso.passa) return { certo: codigo === 0, saida }
    return { certo: codigo === 1 && (caso.espera ? listaCerta(linhas, caso.espera) : daRegra(linhas, caso.regra, caso.cita).length > 0), saida }
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true })
  }
}

await principal(async () => {
  const filtro = process.argv[2]?.toUpperCase()
  const fila = CASOS.filter((c) => !filtro || c.regra === filtro)
  const total = fila.length
  let erros = total === 0 ? 1 : 0
  const trabalhador = async () => {
    for (let caso = fila.shift(); caso; caso = fila.shift()) {
      const { certo, saida } = await testar(caso)
      console.log(`${certo ? 'ok    ' : 'FALHOU'}  ${caso.regra} ${caso.passa ? 'deixa passar' : 'barra'}: ${caso.nome}`)
      if (!certo) {
        erros++
        console.log(saida.replace(/^/gm, '          '))
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(6, Math.floor(os.availableParallelism() / 2))) }, trabalhador))
  console.log(erros === 0 ? `\n${total} casos conferidos: todos certos.` : `\n${erros} caso(s) errado(s) em ${total}.`)
  if (erros > 0) process.exitCode = 1
})
