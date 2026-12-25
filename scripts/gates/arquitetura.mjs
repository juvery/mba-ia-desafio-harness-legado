// Verificador de arquitetura: lê a árvore sintática de cada arquivo com o compilador do TypeScript.
// Conta toda forma de importar (import, import type, export from, require, import() e import('x').Tipo),
// porque ferramentas que olham só o JavaScript gerado não enxergam os imports de tipo.
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const EXTENSOES = /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/
const PASTAS_FORA = new Set(['node_modules', 'dist'])

function listarArquivos(raiz, pasta) {
  const inicio = path.join(raiz, pasta)
  if (!fs.existsSync(inicio)) return []
  const achados = []
  for (const item of fs.readdirSync(inicio, { withFileTypes: true })) {
    const relativo = `${pasta}/${item.name}`
    if (item.isDirectory()) {
      if (!PASTAS_FORA.has(item.name)) achados.push(...listarArquivos(raiz, relativo))
    } else if (EXTENSOES.test(item.name)) {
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

const textoLiteral = (no) => (no && ts.isStringLiteralLike(no) ? no.text : undefined)

/** Especificadores importados pelo arquivo, em qualquer sintaxe. */
function especificadores(fonte) {
  const achados = []
  const anotar = (no) => {
    const texto = textoLiteral(no)
    if (texto !== undefined) achados.push(texto)
  }
  const visitar = (no) => {
    if (ts.isImportDeclaration(no) || ts.isExportDeclaration(no)) anotar(no.moduleSpecifier)
    else if (ts.isExternalModuleReference(no)) anotar(no.expression)
    else if (ts.isImportTypeNode(no) && ts.isLiteralTypeNode(no.argument)) anotar(no.argument.literal)
    else if (ts.isCallExpression(no)) {
      const alvo = no.expression
      const texto = alvo.getText(fonte)
      if (alvo.kind === ts.SyntaxKind.ImportKeyword || /^(?:module\.)?require(?:\.resolve)?$/.test(texto)) anotar(no.arguments[0])
      if (/^import\.meta\.glob/.test(texto)) {
        const lista = no.arguments[0]
        if (lista && ts.isArrayLiteralExpression(lista)) lista.elements.forEach(anotar)
        else anotar(lista)
      }
    }
    ts.forEachChild(no, visitar)
  }
  visitar(fonte)
  achados.push(...fonte.typeReferenceDirectives.map((d) => d.fileName))
  achados.push(...fonte.referencedFiles.map((d) => (d.fileName.startsWith('.') ? d.fileName : `./${d.fileName}`)))
  return [...new Set(achados)]
}

const semParenteses = (no) => {
  while (no && (ts.isParenthesizedExpression(no) || ts.isAsExpression(no) || ts.isNonNullExpression(no) || ts.isSatisfiesExpression(no))) no = no.expression
  return no
}

/** Procura a leitura de `<objeto>.env`, em que o objeto é `process` ou `import.meta`, inclusive por apelido. */
function leAmbiente(fonte, objeto) {
  const apelidos = new Set(objeto === 'process' ? ['process'] : [])
  let achou = false

  const nomeAcessado = (no) => {
    if (ts.isPropertyAccessExpression(no)) return no.name.text
    if (ts.isElementAccessExpression(no)) return textoLiteral(no.argumentExpression)
    return undefined
  }
  const ehObjeto = (bruto) => {
    const no = semParenteses(bruto)
    if (!no) return false
    if (ts.isIdentifier(no)) return apelidos.has(no.text)
    if (objeto === 'import.meta') return ts.isMetaProperty(no) && no.keywordToken === ts.SyntaxKind.ImportKeyword
    return nomeAcessado(no) === 'process'
  }
  const chaves = (padrao) => padrao.elements.map((e) => (e.propertyName ?? e.name).text)

  const visitar = (no) => {
    if (objeto === 'process' && ts.isImportDeclaration(no) && /^(?:node:)?process$/.test(textoLiteral(no.moduleSpecifier) ?? '')) {
      const clausula = no.importClause
      if (clausula?.name) apelidos.add(clausula.name.text)
      const nomes = clausula?.namedBindings
      if (nomes && ts.isNamespaceImport(nomes)) apelidos.add(nomes.name.text)
      if (nomes && ts.isNamedImports(nomes)) {
        for (const e of nomes.elements) {
          const original = (e.propertyName ?? e.name).text
          if (original === 'env') achou = true
          if (original === 'default') apelidos.add(e.name.text)
        }
      }
    }
    if (ts.isVariableDeclaration(no) && no.initializer) {
      if (ts.isIdentifier(no.name) && ehObjeto(no.initializer)) apelidos.add(no.name.text)
      if (ts.isObjectBindingPattern(no.name)) {
        if (ehObjeto(no.initializer) && chaves(no.name).includes('env')) achou = true
        const inicial = semParenteses(no.initializer)
        if (objeto === 'process' && ts.isIdentifier(inicial) && /^global(?:This)?$/.test(inicial.text) && chaves(no.name).includes('process')) achou = true
      }
    }
    if ((ts.isPropertyAccessExpression(no) || ts.isElementAccessExpression(no)) && nomeAcessado(no) === 'env' && ehObjeto(no.expression)) achou = true
    if (ts.isQualifiedName(no) && no.right.text === 'env' && ts.isIdentifier(no.left) && apelidos.has(no.left.text)) achou = true
    ts.forEachChild(no, visitar)
  }
  // Duas passadas: a segunda enxerga apelidos declarados depois do uso.
  visitar(fonte)
  visitar(fonte)
  return achou
}

const ENDERECO_FIXO = /\blocalhost\b|\b127\.0\.0\.1\b|\b0\.0\.0\.0\b|\[::1\]|^\/tmp(?:\/|$)|^(?:https?|postgres(?:ql)?):\/\/[^/]*:\d+/

function enderecoFixo(fonte) {
  let achado
  const visitar = (no) => {
    if (ts.isStringLiteralLike(no) || ts.isTemplateHead(no) || ts.isTemplateMiddle(no) || ts.isTemplateTail(no) || ts.isJsxText(no)) {
      const parte = no.text.match(ENDERECO_FIXO)
      if (parte) achado ??= parte[0]
    }
    if (ts.isCallExpression(no) && ts.isPropertyAccessExpression(no.expression) && no.expression.name.text === 'listen') {
      const porta = no.arguments[0]
      if (porta && ts.isNumericLiteral(porta) && porta.text !== '0') achado ??= `listen(${porta.text})`
    }
    ts.forEachChild(no, visitar)
  }
  visitar(fonte)
  return achado
}

function usaNamespaceExpress(fonte) {
  let achou = false
  const visitar = (no) => {
    if (ts.isQualifiedName(no) && ts.isIdentifier(no.left) && no.left.text === 'Express') achou = true
    ts.forEachChild(no, visitar)
  }
  visitar(fonte)
  return achou
}

// Montado por partes para que este arquivo não contenha as próprias palavras proibidas.
const SUPRESSAO = new RegExp(['eslint' + '-disable', '@ts' + '-ignore', '@ts' + '-expect-error', '@ts' + '-nocheck'].join('|'))
// O knip deixa de acusar export marcado com estas tags do JSDoc.
const TAG_KNIP = /^\s*(?:\/\*\*|\*)\s*@(?:public|beta|alias|internal)\b/m

function testeDesligado(fonte) {
  let achado
  const visitar = (no) => {
    if (ts.isPropertyAccessExpression(no) && /^(?:only|skip|todo|fails|skipIf|runIf)$/.test(no.name.text)) {
      const base = no.expression.getText(fonte)
      if (/^(?:it|test|describe|suite)\b/.test(base)) achado ??= `${base}.${no.name.text}`
    }
    ts.forEachChild(no, visitar)
  }
  visitar(fonte)
  return achado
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
  for (const arquivo of listarArquivos(raiz, pasta)) {
    const fonte = ts.createSourceFile(arquivo, fs.readFileSync(path.join(raiz, arquivo), 'utf8'), ts.ScriptTarget.Latest, true)
    for (const e of especificadores(fonte)) if (!e.startsWith('.')) nomes.add(e.split('/').slice(0, e.startsWith('@') ? 2 : 1).join('/'))
  }
  return nomes
}

const dentro = (arquivo, pasta) => arquivo === pasta || arquivo.startsWith(`${pasta}/`)
const ehPacote = (nome, pacote) => nome === pacote || nome.startsWith(`${pacote}/`)

export function verificarArquitetura(raizBruta) {
  const raiz = fs.realpathSync(raizBruta)
  const violacoes = []
  const acusar = (regra, arquivo, detalhe) => violacoes.push({ regra, arquivo, detalhe })
  const opcoes = { api: opcoesDoPacote(raiz, 'api'), web: opcoesDoPacote(raiz, 'web') }
  const grafo = new Map()

  /** Caminho relativo à raiz do arquivo do repositório importado, ou o nome do pacote. */
  const resolver = (de, especificador) => {
    const limpo = especificador.replace(/[?#].*$/, '')
    const absoluto = path.join(raiz, de)
    const achado = ts.resolveModuleName(limpo, absoluto, opcoes[de.split('/')[0]] ?? {}, ts.sys).resolvedModule?.resolvedFileName
    const real = achado ? ts.sys.realpath(achado) : limpo.startsWith('.') ? path.resolve(path.dirname(absoluto), limpo) : undefined
    const relativo = real && path.relative(raiz, real).split(path.sep).join('/')
    if (relativo && !relativo.startsWith('..') && !relativo.split('/').includes('node_modules')) return { local: relativo }
    return { pacote: limpo }
  }

  for (const arquivo of [...listarArquivos(raiz, 'api'), ...listarArquivos(raiz, 'web')]) {
    const texto = fs.readFileSync(path.join(raiz, arquivo), 'utf8')
    const fonte = ts.createSourceFile(arquivo, texto, ts.ScriptTarget.Latest, true)
    const naApi = dentro(arquivo, 'api/src')
    const noFront = dentro(arquivo, 'web/src')
    const vizinhos = new Set()

    for (const especificador of especificadores(fonte)) {
      const { local, pacote = '' } = resolver(arquivo, especificador)
      const prisma = ehPacote(pacote, '@prisma/client') || ehPacote(pacote, '.prisma/client')
      if (local) vizinhos.add(local)

      if (dentro(arquivo, 'api/src/http') && (prisma || (local && dentro(local, 'api/src/repositories')))) {
        acusar('G4', arquivo, `a camada HTTP não acessa dados: tire o import de "${especificador}" e chame um serviço`)
      }
      if (dentro(arquivo, 'api/src/services')) {
        const express = ['express', 'multer', 'express-serve-static-core', '@types/express', '@types/multer'].some((p) => ehPacote(pacote, p))
        if (express || (local && dentro(local, 'api/src/http'))) {
          acusar('G6', arquivo, `serviço não conhece HTTP: tire o import de "${especificador}" e receba dados do domínio`)
        }
      }
      if (ehPacote(pacote, 'openai') && !dentro(arquivo, 'api/src/integrations')) {
        acusar('G7', arquivo, `"${especificador}" só pode ser importado em api/src/integrations/`)
      }
      if (dentro(arquivo, 'web') && local && dentro(local, 'api')) {
        acusar('G8', arquivo, `o front não importa a API: declare em web/src/ o que vem de "${especificador}"`)
      }
      if (naApi && prisma && !dentro(arquivo, 'api/src/repositories')) {
        acusar('G12', arquivo, 'só api/src/repositories/ fala com o Prisma: crie ou use um repositório')
      }
    }

    if (naApi && !dentro(arquivo, 'api/src/config') && leAmbiente(fonte, 'process')) {
      acusar('G5', arquivo, 'process.env só em api/src/config/: receba o valor pronto da configuração')
    }
    if (noFront && !dentro(arquivo, 'web/src/config') && leAmbiente(fonte, 'import.meta')) {
      acusar('G5', arquivo, 'import.meta.env só em web/src/config/: importe o valor de lá')
    }
    if (dentro(arquivo, 'api/src/services') && usaNamespaceExpress(fonte)) {
      acusar('G6', arquivo, 'serviço não conhece HTTP: troque o tipo global Express por um tipo do domínio')
    }
    if (naApi || noFront) {
      const fixo = enderecoFixo(fonte)
      if (fixo) acusar('G11', arquivo, `endereço fixo "${fixo}": cada cópia tem o seu, que vem da configuração`)
      grafo.set(arquivo, vizinhos)
    }
    const supressao = texto.match(SUPRESSAO)?.[0] ?? texto.match(TAG_KNIP)?.[0].trim() ?? testeDesligado(fonte)
    if (supressao) acusar('G13', arquivo, `"${supressao}" esconde uma violação: corrija a causa`)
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
