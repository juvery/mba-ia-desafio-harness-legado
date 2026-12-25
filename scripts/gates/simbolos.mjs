// Responde, sobre a árvore sintática, a duas perguntas que o texto do código não responde: que módulo um import carrega
// e onde o ambiente é lido. Segue constantes, apelidos e desestruturações pelo símbolo que o TypeScript dá a cada nome,
// então respeita o escopo. Nada do código analisado é executado.
import path from 'node:path'
import ts from 'typescript'

const LIMITE_DE_TEXTOS = 50
const GLOBAIS = { process: ['process'], global: ['globalThis', 'global', 'window', 'self'], require: ['require'], module: ['module'] }
const ehModuloProcess = (texto) => /^(?:node:)?process$/.test(texto)

/** Tira o que não muda o valor: parênteses, asserções de tipo e await. */
function limpar(no) {
  while (no && (ts.isParenthesizedExpression(no) || ts.isAsExpression(no) || ts.isTypeAssertionExpression(no) || ts.isNonNullExpression(no) || ts.isSatisfiesExpression(no) || ts.isAwaitExpression(no))) no = no.expression
  return no
}

const ehAcesso = (no) => ts.isPropertyAccessExpression(no) || ts.isElementAccessExpression(no)
const ehAmbiente = (declaracao) => declaracao.getSourceFile().isDeclarationFile || (ts.getCombinedModifierFlags(declaracao) & ts.ModifierFlags.Ambient) !== 0

/** Os dois lados de uma expressão que pode valer qualquer um deles; a vírgula vale o último. */
function alternativas(no) {
  if (ts.isConditionalExpression(no)) return [no.whenTrue, no.whenFalse]
  if (!ts.isBinaryExpression(no)) return undefined
  const operador = no.operatorToken.kind
  if ([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken].includes(operador)) return [no.left, no.right]
  return [ts.SyntaxKind.CommaToken, ts.SyntaxKind.EqualsToken].includes(operador) ? [no.right] : undefined
}

export function analisar(raiz, arquivos) {
  // Só os arquivos pedidos entram: sem as bibliotecas, `process` fica sem declaração, e é assim que se sabe que é o global.
  const programa = ts.createProgram(arquivos.map((a) => path.join(raiz, a)), {
    allowJs: true, noLib: true, noResolve: true, types: [], strict: true, jsx: ts.JsxEmit.Preserve,
    target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
  })
  const tipos = programa.getTypeChecker()

  // `let p; p = process`: o valor não está na declaração.
  const atribuicoes = new Map()
  const anotarAtribuicoes = (no) => {
    if (ts.isBinaryExpression(no) && no.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(no.left)) {
      const simbolo = tipos.getSymbolAtLocation(no.left)
      if (simbolo) atribuicoes.set(simbolo, [...(atribuicoes.get(simbolo) ?? []), no.right])
    }
    ts.forEachChild(no, anotarAtribuicoes)
  }
  for (const arquivo of arquivos) anotarAtribuicoes(programa.getSourceFile(path.join(raiz, arquivo)))

  function simboloDe(no) {
    if (ts.isShorthandPropertyAssignment(no.parent) && no.parent.name === no) return tipos.getShorthandAssignmentValueSymbol(no.parent)
    return tipos.getSymbolAtLocation(ts.isPropertyAccessExpression(no) ? no.name : ts.isElementAccessExpression(no) ? no.argumentExpression : no)
  }

  /** De onde pode vir o valor de um símbolo: expressões e declarações que não são expressão (import, desestruturação). */
  function origens(simbolo) {
    if (!simbolo) return []
    const alvos = simbolo.flags & ts.SymbolFlags.Alias ? [simbolo, tipos.getAliasedSymbol(simbolo)] : [simbolo]
    return alvos.flatMap((alvo) => [
      ...(atribuicoes.get(alvo) ?? []),
      ...(alvo.declarations ?? []).flatMap((d) => {
        if (ts.isBindingElement(d) || ts.isImportClause(d) || ts.isNamespaceImport(d) || ts.isImportSpecifier(d) || ts.isImportEqualsDeclaration(d)) return [d]
        if (ts.isParameter(d)) return [d]
        if (ts.isShorthandPropertyAssignment(d)) return [d.name]
        if (ts.isExportAssignment(d)) return [d.expression]
        return (ts.isVariableDeclaration(d) || ts.isPropertyAssignment(d) || ts.isPropertyDeclaration(d) || ts.isEnumMember(d)) && d.initializer ? [d.initializer] : []
      }),
    ])
  }

  /** Textos que a expressão pode valer. Vazio quando o valor não está escrito no código. */
  function textos(bruto, vistos = new Set()) {
    const no = limpar(bruto)
    if (!no || vistos.has(no)) return []
    const pilha = new Set(vistos).add(no)
    const valor = (outro) => textos(outro, pilha)
    const juntar = (partes) => partes.reduce((inicios, fins) => inicios.flatMap((a) => fins.map((b) => a + b)).slice(0, LIMITE_DE_TEXTOS), [''])

    if (ts.isStringLiteralLike(no)) return [no.text]
    if (ts.isTemplateExpression(no)) return juntar([[no.head.text], ...no.templateSpans.flatMap((s) => [valor(s.expression), [s.literal.text]])])
    if (ts.isBinaryExpression(no) && no.operatorToken.kind === ts.SyntaxKind.PlusToken) return juntar([valor(no.left), valor(no.right)])
    const lados = alternativas(no)
    if (lados) return [...new Set(lados.flatMap(valor))]
    if (ts.isIdentifier(no) || ehAcesso(no)) {
      const achados = origens(simboloDe(no)).flatMap((o) => (ts.isBindingElement(o) ? origens(propriedadeDe(o)).filter(ts.isExpression).flatMap(valor) : ts.isParameter(o) ? [] : valor(o)))
      if (achados.length > 0) return [...new Set(achados)].slice(0, LIMITE_DE_TEXTOS)
    }
    const tipo = ts.isExpression(no) ? tipos.getTypeAtLocation(no) : undefined
    return tipo?.isStringLiteral() ? [tipo.value] : []
  }

  const nomesDaChave = (nome) => (ts.isComputedPropertyName(nome) ? textos(nome.expression) : [nome.text])
  const chavesDoElemento = (elemento) => (elemento.propertyName || ts.isIdentifier(elemento.name) ? nomesDaChave(elemento.propertyName ?? elemento.name) : [])
  const chavesDoAcesso = (no) => (ts.isPropertyAccessExpression(no) ? [no.name.text] : textos(no.argumentExpression))

  /** Em `const { a: b } = objeto`, a propriedade `a` do objeto. */
  function propriedadeDe(elemento) {
    const dono = elemento.parent.parent
    if (!ts.isObjectBindingPattern(elemento.parent) || !ts.isVariableDeclaration(dono) || !dono.initializer) return undefined
    const tipo = tipos.getTypeAtLocation(dono.initializer)
    return chavesDoElemento(elemento).map((chave) => tipo.getProperty(chave)).find(Boolean)
  }

  /** O nome é o global do Node, e não algo que o arquivo declarou. `declare const process` só dá um tipo ao global. */
  function ehGlobal(identificador) {
    const declaracoes = tipos.getSymbolAtLocation(identificador)?.declarations ?? []
    return !declaracoes.some((d) => d.getSourceFile() === identificador.getSourceFile() && !ehAmbiente(d))
  }

  /** `alvo` alcançado por uma propriedade de outro objeto conhecido: globalThis.process, module.require. */
  function vemDaPropriedade(chaves, base, alvo) {
    if (alvo === 'process') return (chaves.includes('process') && base('global')) || (chaves.includes('default') && base('process'))
    if (alvo === 'global') return chaves.some((c) => GLOBAIS.global.includes(c)) && base('global')
    return alvo === 'require' && chaves.includes('require') && base('module')
  }

  const ehCreateRequire = (no) => (ts.isIdentifier(no) ? no.text === 'createRequire' || origens(simboloDe(no)).some((o) => ts.isImportSpecifier(o) && o.propertyName?.text === 'createRequire') : ts.isPropertyAccessExpression(no) && no.name.text === 'createRequire')

  /** A expressão vale `alvo`: process, import.meta (meta), globalThis (global), require ou module. */
  function eh(bruto, alvo, vistos = new Set()) {
    const no = limpar(bruto)
    if (!no || vistos.has(no)) return false
    const pilha = new Set(vistos).add(no)
    const tambem = (outro, novo = alvo) => eh(outro, novo, pilha)

    const lados = alternativas(no)
    if (lados) return lados.some((lado) => tambem(lado))
    if (alvo === 'meta' && ts.isMetaProperty(no)) return no.keywordToken === ts.SyntaxKind.ImportKeyword
    if (ts.isCallExpression(no)) {
      if (alvo === 'process') return ehCarga(no, pilha) && textos(no.arguments[0]).some(ehModuloProcess)
      return alvo === 'require' && ehCreateRequire(no.expression)
    }
    if (ts.isIdentifier(no)) {
      if (GLOBAIS[alvo]?.includes(no.text) && ehGlobal(no)) return true
    } else if (!ehAcesso(no)) {
      return false
    } else if (vemDaPropriedade(chavesDoAcesso(no), (outro) => tambem(no.expression, outro), alvo)) {
      return true
    }
    return origens(simboloDe(no)).some((o) => {
      if (ts.isBindingElement(o)) return elementoEh(o, alvo, pilha)
      if (ts.isParameter(o)) return parametroEh(o, alvo, pilha)
      if (ts.isImportClause(o) || ts.isNamespaceImport(o)) return alvo === 'process' && importaProcess(o)
      if (ts.isImportSpecifier(o)) return alvo === 'process' && importaProcess(o) && (o.propertyName ?? o.name).text === 'default'
      if (ts.isImportEqualsDeclaration(o)) return alvo === 'process' && ts.isExternalModuleReference(o.moduleReference) && textos(o.moduleReference.expression).some(ehModuloProcess)
      return tambem(o)
    })
  }

  const importaProcess = (no) => {
    while (!ts.isImportDeclaration(no)) no = no.parent
    return textos(no.moduleSpecifier).some(ehModuloProcess)
  }

  /** Valor padrão do parâmetro, ou o módulo em `import('x').then((modulo) => …)`. */
  function parametroEh(parametro, alvo, vistos) {
    if (parametro.initializer && eh(parametro.initializer, alvo, vistos)) return true
    const chamada = parametro.parent.parent
    if (!ts.isCallExpression(chamada) || chamada.arguments[0] !== parametro.parent || parametro.parent.parameters[0] !== parametro) return false
    const metodo = chamada.expression
    return ts.isPropertyAccessExpression(metodo) && metodo.name.text === 'then' && eh(metodo.expression, alvo, vistos)
  }

  /** O objeto desestruturado por `padrao` vale `alvo`. */
  function padraoEh(padrao, alvo, vistos = new Set()) {
    const dono = padrao.parent
    if (ts.isBindingElement(dono)) return elementoEh(dono, alvo, vistos)
    if (ts.isParameter(dono)) return parametroEh(dono, alvo, vistos)
    return ts.isVariableDeclaration(dono) && Boolean(dono.initializer) && eh(dono.initializer, alvo, vistos)
  }

  function elementoEh(elemento, alvo, vistos) {
    if (elemento.initializer && eh(elemento.initializer, alvo, vistos)) return true
    if (!ts.isObjectBindingPattern(elemento.parent)) return false
    if (elemento.dotDotDotToken) return padraoEh(elemento.parent, alvo, vistos)
    return vemDaPropriedade(chavesDoElemento(elemento), (outro) => padraoEh(elemento.parent, outro, vistos), alvo)
  }

  /** import(), require() e require.resolve(), inclusive por apelido e createRequire. */
  function ehCarga(chamada, vistos) {
    const funcao = limpar(chamada.expression)
    if (funcao.kind === ts.SyntaxKind.ImportKeyword || eh(funcao, 'require', vistos)) return true
    return ehAcesso(funcao) && chavesDoAcesso(funcao).includes('resolve') && eh(funcao.expression, 'require', vistos)
  }

  /** Módulos que o arquivo carrega, em qualquer sintaxe. Destino que não está escrito no código fica de fora. */
  function especificadores(fonte) {
    const achados = []
    const anotar = (no) => {
      for (const texto of textos(no)) achados.push({ texto, linha: linhaDe(fonte, no) })
    }
    const visitar = (no) => {
      if (ts.isImportDeclaration(no) || ts.isExportDeclaration(no)) anotar(no.moduleSpecifier)
      else if (ts.isExternalModuleReference(no)) anotar(no.expression)
      else if (ts.isImportTypeNode(no) && ts.isLiteralTypeNode(no.argument)) anotar(no.argument.literal)
      else if (ts.isCallExpression(no)) {
        if (ehCarga(no)) anotar(no.arguments[0])
        else if (/^import\.meta\.glob/.test(no.expression.getText(fonte))) {
          const lista = limpar(no.arguments[0])
          if (lista && ts.isArrayLiteralExpression(lista)) lista.elements.forEach(anotar)
          else anotar(lista)
        }
      }
      ts.forEachChild(no, visitar)
    }
    visitar(fonte)
    const linhaDaPosicao = (posicao) => fonte.getLineAndCharacterOfPosition(posicao).line + 1
    achados.push(...fonte.typeReferenceDirectives.map((d) => ({ texto: d.fileName, linha: linhaDaPosicao(d.pos) })))
    achados.push(...fonte.referencedFiles.map((d) => ({ texto: d.fileName.startsWith('.') ? d.fileName : `./${d.fileName}`, linha: linhaDaPosicao(d.pos) })))
    return achados
  }

  /** Linhas em que o arquivo chega ao `env` de `process` ou de import.meta (`meta`). */
  function leiturasDoAmbiente(fonte, alvo) {
    const linhas = []
    const temEnv = (chaves) => chaves.includes('env')
    const ehLeitura = (no) => {
      if (ehAcesso(no)) return temEnv(chavesDoAcesso(no)) && eh(no.expression, alvo)
      if (ts.isBindingElement(no)) return ts.isObjectBindingPattern(no.parent) && !no.dotDotDotToken && temEnv(chavesDoElemento(no)) && padraoEh(no.parent, alvo)
      if (ts.isBinaryExpression(no) && no.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        const padrao = limpar(no.left)
        return ts.isObjectLiteralExpression(padrao) && padrao.properties.some((p) => p.name && temEnv(nomesDaChave(p.name))) && eh(no.right, alvo)
      }
      // typeof process.env, numa posição de tipo.
      if (ts.isQualifiedName(no)) return no.right.text === 'env' && ts.isIdentifier(no.left) && eh(no.left, alvo)
      if (alvo !== 'process') return false
      if (ts.isImportSpecifier(no)) return importaProcess(no) && (no.propertyName ?? no.name).text === 'env'
      if (ts.isExportDeclaration(no) && textos(no.moduleSpecifier).some(ehModuloProcess)) {
        return !no.exportClause || ts.isNamespaceExport(no.exportClause) || no.exportClause.elements.some((e) => (e.propertyName ?? e.name).text === 'env')
      }
      return false
    }
    const visitar = (no) => {
      if (ehLeitura(no)) linhas.push(linhaDe(fonte, no))
      ts.forEachChild(no, visitar)
    }
    visitar(fonte)
    return linhas
  }

  return { fonteDe: (arquivo) => programa.getSourceFile(path.join(raiz, arquivo)), especificadores, leiturasDoAmbiente }
}

export const linhaDe = (fonte, no) => fonte.getLineAndCharacterOfPosition(no.getStart(fonte)).line + 1
