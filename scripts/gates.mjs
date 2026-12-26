// Roda todas as verificações, sem parar na primeira falha, e termina com a lista de violações.
//   node scripts/gates.mjs                 todas as regras
//   node scripts/gates.mjs --so G1,G2      só as verificações dessas regras
//   node scripts/gates.mjs --raiz <pasta>  outra árvore de arquivos (é o que o hook usa)
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { lerDiagnosticos, unirDiagnosticos } from './gates/diagnosticos.mjs'

const { values: opcoes } = parseArgs({ options: { so: { type: 'string' }, raiz: { type: 'string' } } })
const RAIZ = fs.realpathSync(opcoes.raiz ?? path.resolve(import.meta.dirname, '..'))
const PACOTES = ['api', 'web']
const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), 'balcao-gates-'))

const relativo = (arquivo, base = RAIZ) => path.relative(RAIZ, path.resolve(base, arquivo)).split(path.sep).join('/')
const primeiraLinha = (texto) => String(texto).split('\n')[0].trim().slice(0, 200)

/** Roda um executável de node_modules sem passar pelo npx, para não depender de rede nem de PATH. */
function rodar(pasta, executavel, args, env = {}) {
  return new Promise((resolve) => {
    const processo = spawn(process.execPath, [path.join(RAIZ, executavel), ...args], {
      cwd: path.join(RAIZ, pasta),
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let saida = ''
    let erro = ''
    processo.stdout.on('data', (parte) => (saida += parte))
    processo.stderr.on('data', (parte) => (erro += parte))
    processo.on('error', (e) => resolve({ codigo: 1, saida, erro: String(e) }))
    processo.on('close', (codigo) => resolve({ codigo: codigo ?? 1, saida, erro }))
  })
}

// As configurações do Vitest são módulos ES que só o empacotador resolve: com as opções da API, os tipos delas não carregam.
const PROJETOS_TS = [['api', 'tsconfig.json'], ['api', 'tsconfig.vitest.json'], ['web', 'tsconfig.json']]

async function tipos() {
  const porProjeto = PROJETOS_TS.map(async ([pacote, projeto]) => {
    // skipLibCheck desliga a checagem de todo .d.ts, inclusive dos nossos: aqui ele fica desligado e o erro de biblioteca é descartado.
    const { codigo, saida, erro } = await rodar(pacote, `${pacote}/node_modules/typescript/bin/tsc`, ['--noEmit', '--pretty', 'false', '--skipLibCheck', 'false', '-p', projeto])
    const { diagnosticos, gerais } = lerDiagnosticos(saida)
    if (gerais.length > 0 || (codigo !== 0 && diagnosticos.length === 0)) throw new Error(`tsc em ${pacote}/${projeto}: ${gerais[0] ?? (saida || erro)}`)
    return diagnosticos.filter((d) => !d.arquivo.includes('node_modules/')).map((d) => ({ ...d, arquivo: relativo(d.arquivo, path.join(RAIZ, pacote)) }))
  })
  return unirDiagnosticos(await Promise.all(porProjeto)).map(({ mensagem, ...posicao }) => ({ regra: 'G1', ...posicao, detalhe: mensagem }))
}

async function lint() {
  // --no-inline-config: comentário no código não desliga regra.
  const { codigo, saida, erro } = await rodar('.', 'node_modules/eslint/bin/eslint.js', ['--no-inline-config', '--max-warnings', '0', '--format', 'json', 'api', 'web', 'scripts'])
  let relatorio
  try {
    relatorio = JSON.parse(saida)
  } catch {
    throw new Error(`eslint: ${erro || saida}`)
  }
  const violacoes = relatorio.flatMap((arquivo) =>
    arquivo.messages.map((m) => ({ regra: 'G2', arquivo: relativo(arquivo.filePath), linha: m.line, coluna: m.column, detalhe: `${m.message} (${m.ruleId ?? 'erro de sintaxe'})` })),
  )
  if (codigo !== 0 && violacoes.length === 0) throw new Error(`eslint: ${erro}`)
  return violacoes
}

// O que cada verificação conferiu, para a linha dela no resumo: um ok sozinho não mostra que os testes novos rodaram.
const contagens = {}

async function testes() {
  const relatorio = path.join(temporaria, 'vitest.json')
  const { codigo, saida, erro } = await rodar('api', 'api/node_modules/vitest/vitest.mjs', ['run', `--reporter=${path.join(RAIZ, 'scripts/gates/relator-vitest.mjs')}`], { GATES_SAIDA: relatorio })
  if (!fs.existsSync(relatorio)) throw new Error(`vitest: ${erro || saida}`)
  const { testes: total, falhas } = JSON.parse(fs.readFileSync(relatorio, 'utf8'))
  if (total === 0 && falhas.length === 0) throw new Error('vitest: nenhum teste encontrado em api/src/')
  if (codigo !== 0 && falhas.length === 0) throw new Error(`vitest: ${erro || saida}`)
  contagens.G3 = `${total} testes`
  return falhas.map((f) => ({ regra: 'G3', arquivo: f.arquivo ? relativo(f.arquivo) : 'api/src', linha: f.linha, detalhe: f.detalhe }))
}

const DO_KNIP = {
  files: 'arquivo sem uso',
  exports: 'export sem uso',
  types: 'export de tipo sem uso',
  nsExports: 'export sem uso',
  nsTypes: 'export de tipo sem uso',
  dependencies: 'dependência sem uso',
  devDependencies: 'dependência de desenvolvimento sem uso',
  optionalPeerDependencies: 'dependência sem uso',
}

async function semUso() {
  const { pacotesImportados, recursosSemUso } = await import('./gates/arquitetura.mjs')
  const porPacote = PACOTES.map(async (pacote) => {
    const { codigo, saida, erro } = await rodar(pacote, 'node_modules/knip/bin/knip.js', ['--reporter', 'json', '--no-progress', '--include', 'files,exports,types,nsExports,nsTypes,dependencies'])
    let relatorio
    try {
      relatorio = JSON.parse(saida)
    } catch {
      throw new Error(`knip em ${pacote}/: ${erro || saida}`)
    }
    const violacoes = []
    for (const item of relatorio.issues) {
      for (const [tipo, rotulo] of Object.entries(DO_KNIP)) {
        for (const { name: nome, line: linha } of (item[tipo] ?? []).flat()) {
          const arquivo = relativo(item.file, path.join(RAIZ, pacote))
          // Dependência: o nome vem logo depois do arquivo.
          if (tipo.endsWith('ependencies')) violacoes.push({ regra: 'G10', arquivo: `${arquivo} ${nome}`, linha, detalhe: rotulo })
          else violacoes.push({ regra: 'G10', arquivo, linha, detalhe: tipo === 'files' ? rotulo : `${rotulo}: ${nome}` })
        }
      }
    }
    if (codigo !== 0 && violacoes.length === 0) throw new Error(`knip em ${pacote}/: ${erro || saida}`)
    // O knip não cobra dependência opcional nem par: aqui elas contam como qualquer outra.
    const declaradas = JSON.parse(fs.readFileSync(path.join(RAIZ, pacote, 'package.json'), 'utf8'))
    const importados = pacotesImportados(RAIZ, pacote)
    for (const nome of Object.keys({ ...declaradas.optionalDependencies, ...declaradas.peerDependencies })) {
      if (!importados.has(nome)) violacoes.push({ regra: 'G10', arquivo: `${pacote}/package.json ${nome}`, detalhe: 'dependência sem uso' })
    }
    for (const arquivo of recursosSemUso(RAIZ, pacote)) violacoes.push({ regra: 'G10', arquivo, detalhe: 'arquivo sem uso' })
    return violacoes
  })
  return (await Promise.all(porPacote)).flat()
}

async function arquitetura() {
  const { verificarArquitetura } = await import('./gates/arquitetura.mjs')
  return verificarArquitetura(RAIZ)
}

async function documentacao() {
  const { verificarDocumentacao } = await import('./gates/documentacao.mjs')
  return verificarDocumentacao(RAIZ)
}

const VERIFICACOES = [
  { nome: 'tipos (tsc)', regras: ['G1'], rodar: tipos },
  { nome: 'lint (eslint)', regras: ['G2'], rodar: lint },
  { nome: 'testes unitários (vitest)', regras: ['G3'], rodar: testes },
  { nome: 'arquitetura (verificador próprio)', regras: ['G4', 'G5', 'G6', 'G7', 'G8', 'G9', 'G11', 'G12', 'G13', 'G15'], rodar: arquitetura },
  { nome: 'documentação (verificador próprio)', regras: ['G14'], rodar: documentacao },
  { nome: 'código e dependência sem uso (knip e verificador próprio)', regras: ['G10'], rodar: semUso },
]

const conhecidas = VERIFICACOES.flatMap((v) => v.regras)
const pedidas = opcoes.so ? opcoes.so.split(',').map((r) => r.trim().toUpperCase()) : conhecidas
const estranhas = pedidas.filter((r) => !conhecidas.includes(r))
if (estranhas.length > 0) {
  console.error(`Regra desconhecida: ${estranhas.join(', ')}. As regras são ${conhecidas.join(', ')}.`)
  process.exit(2)
}

const faltando = ['node_modules', 'api/node_modules', 'web/node_modules'].filter((p) => !fs.existsSync(path.join(RAIZ, p)))
if (faltando.length > 0) {
  console.error(`Gates não rodaram: falta ${faltando.join(', ')}. Rode "node scripts/subir.mjs" nesta cópia e tente de novo.`)
  process.exit(2)
}

const resultados = await Promise.all(
  VERIFICACOES.filter((v) => v.regras.some((r) => pedidas.includes(r))).map(async (verificacao) => {
    const inicio = performance.now()
    let violacoes
    try {
      violacoes = (await verificacao.rodar()).filter((v) => pedidas.includes(v.regra))
    } catch (erro) {
      // Ferramenta que não roda reprova: silêncio não é aprovação.
      violacoes = [{ regra: verificacao.regras[0], arquivo: '(ferramenta)', detalhe: `não rodou: ${primeiraLinha(erro.message)}`, completo: erro.message }]
    }
    return { ...verificacao, violacoes, segundos: ((performance.now() - inicio) / 1000).toFixed(1) }
  }),
)
fs.rmSync(temporaria, { recursive: true, force: true })

for (const r of resultados) {
  console.log(`${r.violacoes.length === 0 ? 'ok    ' : 'FALHOU'}  ${r.nome}, ${r.regras.filter((x) => pedidas.includes(x)).join(' ')} (${[contagens[r.regras[0]], `${r.segundos}s`].filter(Boolean).join(', ')})`)
  for (const v of r.violacoes) if (v.completo) console.log(v.completo)
}

// Uma linha por violação, na ordem das regras, dos arquivos e das linhas: a mesma árvore dá sempre a mesma lista.
const comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const violacoes = resultados.flatMap((r) => r.violacoes)
violacoes.sort((a, b) => Number(a.regra.slice(1)) - Number(b.regra.slice(1)) || comparar(a.arquivo, b.arquivo) || (a.linha ?? 0) - (b.linha ?? 0) || (a.coluna ?? 0) - (b.coluna ?? 0) || comparar(a.detalhe, b.detalhe))

console.log()
if (violacoes.length === 0) {
  console.log('Gates: nenhuma violação.')
} else {
  console.log(`Violações (${violacoes.length}):`)
  for (const { regra, arquivo, linha, coluna, detalhe } of violacoes) {
    console.log(`${regra} ${arquivo} - ${linha ? `linha ${linha}: ` : ''}${primeiraLinha(detalhe)}${coluna ? ` (coluna ${coluna})` : ''}`)
  }
  process.exitCode = 1
}
