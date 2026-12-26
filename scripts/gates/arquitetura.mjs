// Verificador de arquitetura: lê a árvore sintática de cada arquivo com o compilador do TypeScript.
// Conta toda forma de importar (import, import type, export from, require, import() e import('x').Tipo),
// porque ferramentas que olham só o JavaScript gerado não enxergam os imports de tipo.
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { analisar, linhaDe } from './simbolos.mjs'

const EXTENSOES = /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/
// Só o que é instalado ou gerado. A saída do build tem lugar certo: uma pasta dist dentro de src é código como outro qualquer.
const ehDeFora = (relativo) => relativo.endsWith('/node_modules') || relativo === 'api/dist' || relativo === 'web/dist'

const ehCodigo = (nome) => EXTENSOES.test(nome)

function listarArquivos(raiz, pasta, aceita = ehCodigo) {
  const inicio = path.join(raiz, pasta)
  if (!fs.existsSync(inicio)) return []
  const achados = []
  for (const item of fs.readdirSync(inicio, { withFileTypes: true })) {
    const relativo = `${pasta}/${item.name}`
    if (item.isDirectory()) {
      if (!ehDeFora(relativo)) achados.push(...listarArquivos(raiz, relativo, aceita))
    } else if (aceita(item.name)) {
      achados.push(relativo)
    }
  }
  return achados
}

function opcoesDoPacote(raiz, pacote) {
  const arquivo = path.join(raiz, pacote, 'tsconfig.json')
  if (!fs.existsSync(arquivo)) return {}
  const lido = ts.readConfigFile(arquivo, ts.sys.readFile)
  return ts.convertCompilerOptionsFromJson(lido.config?.compilerOptions ?? {}, path.dirname(arquivo)).options
}

const ENDERECO_FIXO = /\blocalhost\b|\b127\.0\.0\.1\b|\b0\.0\.0\.0\b|\[::1\]|^\/tmp(?:\/|$)|^(?:https?|postgres(?:ql)?):\/\/[^/]*:\d+/

/** Nós do arquivo que passam no teste, cada um com o texto a mostrar e a linha. */
function ocorrencias(fonte, textoDe) {
  const achados = []
  const visitar = (no) => {
    const texto = textoDe(no)
    if (texto) achados.push({ texto, linha: linhaDe(fonte, no) })
    ts.forEachChild(no, visitar)
  }
  visitar(fonte)
  return achados
}

const enderecosFixos = (fonte) => ocorrencias(fonte, (no) => {
  if (ts.isStringLiteralLike(no) || ts.isTemplateHead(no) || ts.isTemplateMiddle(no) || ts.isTemplateTail(no) || ts.isJsxText(no)) return no.text.match(ENDERECO_FIXO)?.[0]
  if (ts.isCallExpression(no) && ts.isPropertyAccessExpression(no.expression) && no.expression.name.text === 'listen') {
    const porta = no.arguments[0]
    if (porta && ts.isNumericLiteral(porta) && porta.text !== '0') return `listen(${porta.text})`
  }
})

const usosDoNamespaceExpress = (fonte) => ocorrencias(fonte, (no) => ts.isQualifiedName(no) && ts.isIdentifier(no.left) && no.left.text === 'Express' && no.getText(fonte))

// Montado por partes para que este arquivo não contenha as próprias palavras proibidas.
const SUPRESSAO = new RegExp(['eslint' + '-disable', '@ts' + '-ignore', '@ts' + '-expect-error', '@ts' + '-nocheck'].join('|'), 'g')
// O knip deixa de acusar export marcado com estas tags do JSDoc.
const TAG_KNIP = /^\s*(?:\/\*\*|\*)\s*@(?:public|beta|alias|internal)\b/gm

const DESLIGA = /^(?:only|skip|todo|fails)$/

/** it('x', { skip: true }, …): a opção vale o mesmo que it.skip. Só `false` escrito ali a mantém ligada. */
function desligadoPorOpcao(fonte, no) {
  if (!ts.isCallExpression(no) || !/^(?:it|test|describe|suite)\b/.test(no.expression.getText(fonte))) return undefined
  const opcoes = no.arguments.filter(ts.isObjectLiteralExpression).flatMap((objeto) => [...objeto.properties])
  const opcao = opcoes.find((p) => p.name && DESLIGA.test(p.name.text) && !(ts.isPropertyAssignment(p) && p.initializer.kind === ts.SyntaxKind.FalseKeyword))
  return opcao && opcao.getText(fonte)
}

const testesDesligados = (fonte) => ocorrencias(fonte, (no) => {
  const opcao = desligadoPorOpcao(fonte, no)
  if (opcao) return opcao
  if (!ts.isPropertyAccessExpression(no) || !/^(?:only|skip|todo|fails|skipIf|runIf)$/.test(no.name.text)) return undefined
  const base = no.expression.getText(fonte)
  return /^(?:it|test|describe|suite)\b/.test(base) && `${base}.${no.name.text}`
})

function supressoes(fonte) {
  const noTexto = [SUPRESSAO, TAG_KNIP].flatMap((padrao) => [...fonte.text.matchAll(padrao)]).map((achado) => ({
    texto: achado[0].trim(),
    linha: fonte.getLineAndCharacterOfPosition(achado.index + achado[0].search(/\S/)).line + 1,
  }))
  return [...noTexto, ...testesDesligados(fonte)]
}

/** Componentes fortemente conexos (Tarjan): cada um com mais de um arquivo, ou com laço em si mesmo, é um ciclo. */
function ciclos(grafo) {
  const indice = new Map()
  const baixo = new Map()
  const pilha = []
  const naPilha = new Set()
  const saida = []
  const visitar = (v) => {
    indice.set(v, indice.size)
    baixo.set(v, indice.get(v))
    pilha.push(v)
    naPilha.add(v)
    for (const w of grafo.get(v) ?? []) {
      if (!indice.has(w)) {
        visitar(w)
        baixo.set(v, Math.min(baixo.get(v), baixo.get(w)))
      } else if (naPilha.has(w)) {
        baixo.set(v, Math.min(baixo.get(v), indice.get(w)))
      }
    }
    if (baixo.get(v) === indice.get(v)) {
      const grupo = []
      let w
      do {
        w = pilha.pop()
        naPilha.delete(w)
        grupo.push(w)
      } while (w !== v)
      if (grupo.length > 1 || grafo.get(v)?.has(v)) saida.push(grupo.sort())
    }
  }
  for (const v of grafo.keys()) if (!indice.has(v)) visitar(v)
  return saida
}

/** Nomes dos pacotes que os arquivos de uma pasta importam. */
export function pacotesImportados(raiz, pasta) {
  const nomes = new Set()
  const arquivos = listarArquivos(raiz, pasta)
  const { fonteDe, especificadores } = analisar(raiz, arquivos)
  for (const arquivo of arquivos) {
    for (const { texto: e } of especificadores(fonteDe(arquivo))) if (!e.startsWith('.')) nomes.add(e.split('/').slice(0, e.startsWith('@') ? 2 : 1).join('/'))
  }
  return nomes
}

const dentro = (arquivo, pasta) => arquivo === pasta || arquivo.startsWith(`${pasta}/`)
const ehPacote = (nome, pacote) => nome === pacote || nome.startsWith(`${pacote}/`)

/**
 * Arquivos de src que não são código (css, json, imagem) e a que ninguém chega. O knip só acusa arquivo de código.
 * Parte do que o código e o index.html usam e segue de um css para outro, por @import e url().
 */
export function recursosSemUso(raizBruta, pacote) {
  const raiz = fs.realpathSync(raizBruta)
  const recursos = new Set(listarArquivos(raiz, `${pacote}/src`, (nome) => !ehCodigo(nome) && !nome.startsWith('.')))
  const ler = (arquivo) => fs.readFileSync(path.join(raiz, arquivo), 'utf8')
  const codigo = listarArquivos(raiz, pacote)
  const modulos = new Set(codigo.map((arquivo) => arquivo.replace(/(?:\/index)?\.\w+$/, '')))
  const usados = new Set()
  const usar = (de, alvo) => {
    const limpo = path.posix.join(path.posix.dirname(de), alvo.replace(/[?#].*$/, ''))
    // require('./dados') só carrega dados.json quando não há dados.ts nem dados/index.ts.
    const arquivo = recursos.has(limpo) || modulos.has(limpo) ? limpo : `${limpo}.json`
    if (!recursos.has(arquivo) || usados.has(arquivo)) return
    usados.add(arquivo)
    if (!arquivo.endsWith('.css')) return
    const css = ler(arquivo).replace(/\/\*[\s\S]*?\*\//g, '')
    for (const [, importado, url] of css.matchAll(/@import\s+["']([^"']+)["']|url\(\s*["']?([^"')\s]+)/g)) usar(arquivo, importado ?? url)
  }

  const { fonteDe, especificadores } = analisar(raiz, codigo)
  for (const arquivo of codigo) for (const { texto } of especificadores(fonteDe(arquivo))) if (texto.startsWith('.')) usar(arquivo, texto)
  const pagina = `${pacote}/index.html`
  if (fs.existsSync(path.join(raiz, pagina))) {
    for (const [, alvo] of ler(pagina).replace(/<!--[\s\S]*?-->/g, '').matchAll(/\b(?:src|href)=["']\/?([^"']+)["']/g)) usar(pagina, alvo)
  }
  return [...recursos].filter((r) => !usados.has(r))
}

// Quem importa este arquivo tem o cliente na mão, mesmo sem citar o pacote.
const CLIENTE_DO_PRISMA = 'api/src/repositories/prisma.ts'

export function verificarArquitetura(raizBruta) {
  const raiz = fs.realpathSync(raizBruta)
  const violacoes = []
  const acusar = (regra, arquivo, detalhe, linha) => violacoes.push({ regra, arquivo, detalhe, linha })
  const opcoes = { api: opcoesDoPacote(raiz, 'api'), web: opcoesDoPacote(raiz, 'web') }
  const grafo = new Map()

  /** Caminho relativo à raiz do arquivo do repositório importado, ou os nomes por que se conhece o pacote. */
  const resolver = (de, especificador) => {
    // O # no começo é apelido do package.json; no meio, como ?, é o que o Vite aceita depois do nome.
    const limpo = especificador.replace(/(?!^)[?#].*$/, '')
    const absoluto = path.join(raiz, de)
    const achado = ts.resolveModuleName(limpo, absoluto, opcoes[de.split('/')[0]] ?? {}, ts.sys).resolvedModule
    // Para o Vite, o caminho que começa com / parte da pasta do pacote.
    const pasta = limpo.startsWith('/') ? path.join(raiz, de.split('/')[0]) : path.dirname(absoluto)
    const real = achado ? ts.sys.realpath(achado.resolvedFileName) : /^[./]/.test(limpo) ? path.join(pasta, limpo) : undefined
    const relativo = real && path.relative(raiz, real).split(path.sep).join('/')
    if (relativo && !relativo.startsWith('..') && !relativo.split('/').includes('node_modules')) return { local: relativo, pacotes: [] }
    // Um caminho até node_modules ou um apelido no package.json chega ao mesmo pacote com outro nome.
    return { pacotes: [limpo, achado?.packageId?.name, relativo?.split('node_modules/').at(-1)].filter(Boolean) }
  }

  const arquivos = [...listarArquivos(raiz, 'api'), ...listarArquivos(raiz, 'web')]
  const { fonteDe, especificadores, leiturasDoAmbiente, entradasDoPrisma, duvidas } = analisar(raiz, arquivos)
  for (const arquivo of arquivos) {
    const fonte = fonteDe(arquivo)
    const naApi = dentro(arquivo, 'api/src')
    const noFront = dentro(arquivo, 'web/src')
    const vizinhos = new Set()
    const semPrisma = naApi && !dentro(arquivo, 'api/src/repositories')
    const linhasDoPrisma = new Set()

    for (const { texto: especificador, linha } of especificadores(fonte)) {
      const { local, pacotes } = resolver(arquivo, especificador)
      const usa = (...nomes) => nomes.some((nome) => pacotes.some((pacote) => ehPacote(pacote, nome)))
      const prisma = usa('@prisma/client', '.prisma/client')
      if (local) vizinhos.add(local)

      if (dentro(arquivo, 'api/src/http') && (prisma || (local && dentro(local, 'api/src/repositories')))) {
        acusar('G4', arquivo, `a camada HTTP não acessa dados: tire o import de "${especificador}" e chame um serviço`, linha)
      }
      if (dentro(arquivo, 'api/src/services')) {
        if (usa('express', 'multer', 'express-serve-static-core', '@types/express', '@types/multer') || (local && dentro(local, 'api/src/http'))) {
          acusar('G6', arquivo, `serviço não conhece HTTP: tire o import de "${especificador}" e receba dados do domínio`, linha)
        }
      }
      if (usa('openai') && !dentro(arquivo, 'api/src/integrations')) {
        acusar('G7', arquivo, `"${especificador}" só pode ser importado em api/src/integrations/`, linha)
      }
      if (dentro(arquivo, 'web') && local && dentro(local, 'api')) {
        acusar('G8', arquivo, `o front não importa a API: declare em web/src/ o que vem de "${especificador}"`, linha)
      }
      if (semPrisma && (prisma || local === CLIENTE_DO_PRISMA)) {
        linhasDoPrisma.add(linha)
        acusar('G12', arquivo, 'só api/src/repositories/ fala com o Prisma: crie ou use um repositório', linha)
      }
    }

    // O cliente também chega por outro repositório, que o reexporte ou o devolva.
    for (const linha of new Set(semPrisma ? entradasDoPrisma(fonte) : [])) {
      if (!linhasDoPrisma.has(linha)) acusar('G12', arquivo, 'o cliente do Prisma chega aqui por um repositório: ele deve expor consultas, e não o cliente', linha)
    }
    const ambiente = naApi && !dentro(arquivo, 'api/src/config') ? 'process' : noFront && !dentro(arquivo, 'web/src/config') ? 'meta' : undefined
    if (ambiente) {
      const conselho = ambiente === 'process' ? 'process.env só em api/src/config/: receba o valor pronto da configuração' : 'import.meta.env só em web/src/config/: importe o valor de lá'
      for (const linha of leiturasDoAmbiente(fonte, ambiente)) acusar('G5', arquivo, conselho, linha)
    }
    // Na dúvida, a linha também diz que invariantes daquela pasta podem estar sendo quebradas.
    const emJogo = {
      ambiente: ['G5'],
      modulo: [dentro(arquivo, 'api/src/http') && 'G4', dentro(arquivo, 'api/src/services') && 'G6', !dentro(arquivo, 'api/src/integrations') && 'G7', dentro(arquivo, 'web') && 'G8', semPrisma && 'G12'].filter(Boolean),
    }
    for (const { sobre, detalhe, linha } of duvidas(fonte, ambiente)) acusar('G15', arquivo, `${detalhe} (em jogo: ${emJogo[sobre].join(', ')})`, linha)
    if (dentro(arquivo, 'api/src/services')) {
      for (const { texto, linha } of usosDoNamespaceExpress(fonte)) acusar('G6', arquivo, `serviço não conhece HTTP: troque o tipo global "${texto}" por um tipo do domínio`, linha)
    }
    if (naApi || noFront) {
      for (const { texto, linha } of enderecosFixos(fonte)) acusar('G11', arquivo, `endereço fixo "${texto}": cada cópia tem o seu, que vem da configuração`, linha)
      grafo.set(arquivo, vizinhos)
    }
    for (const { texto, linha } of supressoes(fonte)) acusar('G13', arquivo, `"${texto}" esconde uma violação: corrija a causa`, linha)
  }

  for (const vizinhos of grafo.values()) for (const v of vizinhos) if (!grafo.has(v)) vizinhos.delete(v)
  for (const grupo of ciclos(grafo)) {
    for (const arquivo of grupo) acusar('G9', arquivo, `import circular entre: ${grupo.join(', ')}`)
  }

  const compose = path.join(raiz, 'docker-compose.yml')
  if (fs.existsSync(compose)) {
    const fixo = fs.readFileSync(compose, 'utf8').match(/^\s*(?:-\s*["']?(?:[\d.]+:)?\d+:\d+|published:\s*\S+|container_name:.*)/m)
    if (fixo) acusar('G11', 'docker-compose.yml', `"${fixo[0].trim()}" prende uma porta ou um nome: a segunda cópia não sobe`)
  }
  return violacoes
}
