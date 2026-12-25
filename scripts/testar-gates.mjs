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

function rodarGates(pasta, regra) {
  return new Promise((resolve) => {
    const processo = spawn(process.execPath, [path.join(import.meta.dirname, 'gates.mjs'), '--raiz', pasta, '--so', regra], { stdio: ['ignore', 'pipe', 'pipe'] })
    let saida = ''
    processo.stdout.on('data', (p) => (saida += p))
    processo.stderr.on('data', (p) => (saida += p))
    processo.on('close', (codigo) => resolve({ codigo, saida }))
  })
}

async function testar(caso) {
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
    const { codigo, saida } = await rodarGates(pasta, caso.regra)
    const citou = saida.split('\n').some((linha) => linha.startsWith(`${caso.regra} ${caso.cita} `))
    return { certo: caso.passa ? codigo === 0 : codigo === 1 && citou, saida }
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
