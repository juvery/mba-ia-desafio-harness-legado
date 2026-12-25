// Responde, sobre a árvore sintática, a duas perguntas que o texto do código não responde: que módulo um import carrega
// e onde o ambiente é lido. Para isso calcula o que cada expressão pode valer, seguindo constantes, apelidos, propriedades,
// desestruturações, parâmetros e retornos de função pelo símbolo que o TypeScript dá a cada nome, então respeita o escopo.
// Nada do código analisado é executado.
import path from 'node:path'
import ts from 'typescript'

const LIMITE_DE_VALORES = 50
const LIMITE_DO_CAMINHO = 60
// Funções que se chamam umas às outras têm caminhos demais para percorrer: passou disso, vale o que já foi achado.
const LIMITE_DE_PASSOS = 5000

// Um valor é um texto, um nó (objeto, lista, função ou classe) ou uma marca: algo do ambiente de execução que as regras procuram.
const marca = (nome) => ({ marca: nome })
const texto = (valor) => ({ texto: valor })
const GLOBAIS = { process: 'process', globalThis: 'global', global: 'global', window: 'global', self: 'global', require: 'require', module: 'module', Object: 'Object', Reflect: 'Reflect' }
const PROPRIEDADES = {
  process: { env: 'env' },
  meta: { env: 'env', glob: 'glob' },
  global: { process: 'process', globalThis: 'global', global: 'global', window: 'global', self: 'global' },
  module: { require: 'require' },
  require: { resolve: 'resolve' },
  Object: { freeze: 'mesmo', seal: 'mesmo' },
  Reflect: { get: 'Reflect.get' },
  'modulo process': { env: 'env', default: 'process' },
  'modulo module': { createRequire: 'createRequire', default: 'modulo module', Module: 'modulo module' },
}

const moduloDoNode = (nome) => nome.match(/^(?:node:)?(process|module)$/)?.[1]
const ehProcess = (valor) => valor.marca === 'process' || valor.marca === 'modulo process'
const ehMeta = (valor) => valor.marca === 'meta'

/** Tira o que não muda o valor: parênteses, asserções de tipo e await. */
function limpar(no) {
  while (no && (ts.isParenthesizedExpression(no) || ts.isAsExpression(no) || ts.isTypeAssertionExpression(no) || ts.isNonNullExpression(no) || ts.isSatisfiesExpression(no) || ts.isAwaitExpression(no))) no = no.expression
  return no
}

const ehAcesso = (no) => ts.isPropertyAccessExpression(no) || ts.isElementAccessExpression(no)
const ehAtribuicao = (no) => ts.isBinaryExpression(no) && no.operatorToken.kind === ts.SyntaxKind.EqualsToken
const ehAmbiente = (declaracao) => declaracao.getSourceFile().isDeclarationFile || (ts.getCombinedModifierFlags(declaracao) & ts.ModifierFlags.Ambient) !== 0

/** Os dois lados de uma expressão que pode valer qualquer um deles; a vírgula e a atribuição valem o lado direito. */
function alternativas(no) {
  if (ts.isConditionalExpression(no)) return [no.whenTrue, no.whenFalse]
  if (!ts.isBinaryExpression(no)) return undefined
  const operador = no.operatorToken.kind
  if ([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken].includes(operador)) return [no.left, no.right]
  return [ts.SyntaxKind.CommaToken, ts.SyntaxKind.EqualsToken].includes(operador) ? [no.right] : undefined
}

function semRepetir(valores) {
  const vistos = new Map()
  for (const valor of valores) {
    const chave = valor.no ?? (valor.marca ? `marca ${valor.marca}` : `texto ${valor.texto}`)
    if (!vistos.has(chave)) vistos.set(chave, valor)
  }
  return [...vistos.values()].slice(0, LIMITE_DE_VALORES)
}

/** As expressões que a função devolve, sem entrar nas funções de dentro dela. */
function retornos(funcao) {
  if (!funcao.body) return []
  if (!ts.isBlock(funcao.body)) return [funcao.body]
  const achados = []
  const visitar = (no) => {
    if (ts.isFunctionLike(no) || ts.isClassLike(no)) return
    if (ts.isReturnStatement(no) && no.expression) achados.push(no.expression)
    ts.forEachChild(no, visitar)
  }
  ts.forEachChild(funcao.body, visitar)
  return achados
}

export function analisar(raiz, arquivos) {
  // Só os arquivos pedidos entram: sem as bibliotecas, `process` fica sem declaração, e é assim que se sabe que é o global.
  const programa = ts.createProgram(arquivos.map((a) => path.join(raiz, a)), {
    allowJs: true, noLib: true, noResolve: true, types: [], strict: true, jsx: ts.JsxEmit.Preserve,
    target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
  })
  const tipos = programa.getTypeChecker()

  function simboloDe(no) {
    if (no.parent && ts.isShorthandPropertyAssignment(no.parent) && no.parent.name === no) return tipos.getShorthandAssignmentValueSymbol(no.parent)
    return tipos.getSymbolAtLocation(ts.isPropertyAccessExpression(no) ? no.name : no)
  }
  const seguirAlias = (simbolo) => (simbolo && simbolo.flags & ts.SymbolFlags.Alias ? tipos.getAliasedSymbol(simbolo) : simbolo)

  // O que não está na declaração: `let p; p = process` e os argumentos de cada chamada de uma função.
  const atribuicoes = new Map()
  const chamadas = new Map()
  const guardar = (mapa, simbolo, no) => simbolo && mapa.set(simbolo, [...(mapa.get(simbolo) ?? []), no])
  const indexar = (no) => {
    if (ehAtribuicao(no) && (ts.isIdentifier(no.left) || ts.isPropertyAccessExpression(no.left))) guardar(atribuicoes, seguirAlias(simboloDe(no.left)), no.right)
    if (ts.isCallExpression(no) && (ts.isIdentifier(no.expression) || ts.isPropertyAccessExpression(no.expression))) guardar(chamadas, seguirAlias(simboloDe(no.expression)), no)
    ts.forEachChild(no, indexar)
  }
  for (const arquivo of arquivos) indexar(programa.getSourceFile(path.join(raiz, arquivo)))

  // Cada nó é calculado uma vez. Resultado cortado por ciclo depende de por onde se entrou, e por isso não é guardado.
  const calculados = new Map()
  let cortes = 0
  let passos = 0
  function comGuarda(no, caminho, calcular) {
    if (calculados.has(no)) return calculados.get(no)
    if (caminho.size === 0) passos = 0
    if (caminho.has(no) || caminho.size > LIMITE_DO_CAMINHO || ++passos > LIMITE_DE_PASSOS) {
      cortes++
      return []
    }
    const antes = cortes
    const valores = semRepetir(calcular(new Set(caminho).add(no)))
    if (cortes === antes || caminho.size === 0) calculados.set(no, valores)
    return valores
  }

  /** Tudo o que a expressão pode valer. Vazio quando o valor não está escrito no código. */
  function valoresDe(bruto, caminho = new Set()) {
    const no = limpar(bruto)
    return no ? comGuarda(no, caminho, (c) => calcular(no, c)) : []
  }
  const textosDe = (no, caminho) => valoresDe(no, caminho).flatMap((v) => (v.texto === undefined ? [] : [v.texto]))

  function calcular(no, caminho) {
    const valor = (outro) => valoresDe(outro, caminho)
    const juntar = (partes) => partes.reduce((inicios, fins) => inicios.flatMap((a) => fins.map((b) => a + b)).slice(0, LIMITE_DE_VALORES), ['']).map(texto)

    if (ts.isStringLiteralLike(no) || ts.isNumericLiteral(no)) return [texto(no.text)]
    if (ts.isTemplateExpression(no)) return juntar([[no.head.text], ...no.templateSpans.flatMap((s) => [textosDe(s.expression, caminho), [s.literal.text]])])
    if (ts.isBinaryExpression(no) && no.operatorToken.kind === ts.SyntaxKind.PlusToken) return juntar([textosDe(no.left, caminho), textosDe(no.right, caminho)])
    const lados = alternativas(no)
    if (lados) return lados.flatMap(valor)
    if (ts.isMetaProperty(no)) return no.keywordToken === ts.SyntaxKind.ImportKeyword ? [marca('meta')] : []
    if (ts.isObjectLiteralExpression(no) || ts.isArrayLiteralExpression(no) || ts.isFunctionLike(no) || ts.isClassLike(no)) return [{ no }]
    if (ts.isCallExpression(no)) return valoresDaChamada(no, caminho)

    let achados = []
    if (ts.isIdentifier(no)) {
      if (Object.hasOwn(GLOBAIS, no.text) && ehGlobal(no)) return [marca(GLOBAIS[no.text])]
      achados = valoresDoSimbolo(simboloDe(no), caminho)
    } else if (ehAcesso(no)) {
      achados = chavesDoAcesso(no, caminho).flatMap((chave) => propriedade(no.expression, chave, caminho))
    }
    if (achados.length > 0) return achados
    // Um tipo de um texto só também diz o valor: `const nome: 'zod' = ler()`.
    const tipo = ts.isExpression(no) ? tipos.getTypeAtLocation(no) : undefined
    return tipo?.isStringLiteral() ? [texto(tipo.value)] : []
  }

  function valoresDaChamada(no, caminho) {
    if (no.expression.kind === ts.SyntaxKind.ImportKeyword) return moduloCarregado(no, caminho)
    return valoresDe(no.expression, caminho).flatMap((funcao) => {
      if (funcao.marca === 'require') return moduloCarregado(no, caminho)
      if (funcao.marca === 'createRequire') return [marca('require')]
      if (funcao.marca === 'mesmo') return valoresDe(no.arguments[0], caminho)
      if (funcao.marca === 'Reflect.get') return textosDe(no.arguments[1], caminho).flatMap((chave) => propriedade(no.arguments[0], chave, caminho))
      return funcao.no && ts.isFunctionLike(funcao.no) ? retornos(funcao.no).flatMap((r) => valoresDe(r, caminho)) : []
    })
  }

  const moduloCarregado = (no, caminho) => textosDe(no.arguments[0], caminho).flatMap(valorDoModulo)
  const valorDoModulo = (nome) => (moduloDoNode(nome) ? [marca(`modulo ${moduloDoNode(nome)}`)] : [])

  /** O que `objeto[chave]` pode valer. */
  function propriedade(objeto, chave, caminho) {
    const base = limpar(objeto)
    const achados = valoresDe(base, caminho).flatMap((valor) => propriedadeDoValor(valor, chave, caminho))
    if (achados.length > 0) return achados
    // Enum, membro estático e namespace não são objetos no código: quem conhece as propriedades deles é o tipo.
    return valoresDoSimbolo(tipos.getTypeAtLocation(base).getProperty(chave), caminho)
  }

  function propriedadeDoValor(valor, chave, caminho) {
    if (valor.marca) return Object.hasOwn(PROPRIEDADES[valor.marca] ?? {}, chave) ? [marca(PROPRIEDADES[valor.marca][chave])] : []
    if (!valor.no) return []
    if (ts.isArrayLiteralExpression(valor.no)) return /^\d+$/.test(chave) && valor.no.elements[chave] ? valoresDe(valor.no.elements[chave], caminho) : []
    if (!ts.isObjectLiteralExpression(valor.no)) return []
    return valor.no.properties.flatMap((p) => {
      if (ts.isSpreadAssignment(p)) return propriedade(p.expression, chave, caminho)
      if (!nomesDaChave(p.name, caminho).includes(chave)) return []
      if (ts.isPropertyAssignment(p)) return valoresDe(p.initializer, caminho)
      if (ts.isShorthandPropertyAssignment(p)) return valoresDe(p.name, caminho)
      return ts.isGetAccessor(p) ? retornos(p).flatMap((r) => valoresDe(r, caminho)) : [{ no: p }]
    })
  }

  function valoresDoSimbolo(simbolo, caminho) {
    if (!simbolo) return []
    const alvo = seguirAlias(simbolo)
    const doImport = alvo === simbolo ? [] : (simbolo.declarations ?? []).flatMap(valoresDoImport)
    const atribuidos = (atribuicoes.get(alvo) ?? []).flatMap((no) => valoresDe(no, caminho))
    return [...doImport, ...atribuidos, ...(alvo?.declarations ?? []).flatMap((d) => valoresDaDeclaracao(d, caminho))]
  }

  function valoresDaDeclaracao(d, caminho) {
    if (ts.isBindingElement(d)) return valoresDoElemento(d, caminho)
    if (ts.isParameter(d)) return valoresDoParametro(d, caminho)
    if (ts.isShorthandPropertyAssignment(d)) return valoresDe(d.name, caminho)
    if (ts.isExportAssignment(d)) return valoresDe(d.expression, caminho)
    if (ts.isGetAccessor(d)) return retornos(d).flatMap((r) => valoresDe(r, caminho))
    if (ts.isFunctionLike(d) || ts.isClassLike(d)) return [{ no: d }]
    return (ts.isVariableDeclaration(d) || ts.isPropertyAssignment(d) || ts.isPropertyDeclaration(d) || ts.isEnumMember(d)) && d.initializer ? valoresDe(d.initializer, caminho) : []
  }

  /** Só os módulos do Node que as regras procuram: o que vem de arquivo do repositório é seguido pelo símbolo. */
  function valoresDoImport(d) {
    if (ts.isImportEqualsDeclaration(d)) return ts.isExternalModuleReference(d.moduleReference) ? textosDe(d.moduleReference.expression).flatMap(valorDoModulo) : valoresDe(d.moduleReference)
    if (!ts.isImportClause(d) && !ts.isNamespaceImport(d) && !ts.isImportSpecifier(d)) return []
    const modulos = valoresDoModuloImportado(d)
    if (ts.isNamespaceImport(d)) return modulos
    const nome = ts.isImportClause(d) ? 'default' : (d.propertyName ?? d.name).text
    return modulos.flatMap((modulo) => propriedadeDoValor(modulo, nome))
  }
  function valoresDoModuloImportado(no) {
    while (!ts.isImportDeclaration(no)) no = no.parent
    return textosDe(no.moduleSpecifier).flatMap(valorDoModulo)
  }

  /** Valor padrão, argumento das chamadas da função e o módulo em `import('x').then((modulo) => …)`. */
  function valoresDoParametro(parametro, caminho) {
    const funcao = parametro.parent
    const posicao = funcao.parameters.indexOf(parametro)
    const padrao = parametro.initializer ? valoresDe(parametro.initializer, caminho) : []
    let dono = funcao.parent
    while (ts.isParenthesizedExpression(dono)) dono = dono.parent
    if (ts.isCallExpression(dono) && limpar(dono.arguments[0]) === funcao && ts.isPropertyAccessExpression(dono.expression) && dono.expression.name.text === 'then') {
      return posicao === 0 ? [...padrao, ...valoresDe(dono.expression.expression, caminho)] : padrao
    }
    const nome = funcao.name ?? ((ts.isVariableDeclaration(dono) || ts.isPropertyAssignment(dono) || ts.isPropertyDeclaration(dono)) && dono.name)
    const daFuncao = ts.isCallExpression(dono) && limpar(dono.expression) === funcao ? [dono] : ((nome && chamadas.get(tipos.getSymbolAtLocation(nome))) || [])
    return [...padrao, ...daFuncao.flatMap((chamada) => (chamada.arguments[posicao] ? valoresDe(chamada.arguments[posicao], caminho) : []))]
  }

  /** O que é desestruturado por `padrao`. */
  function valoresDoPadrao(padrao, caminho) {
    const dono = padrao.parent
    if (ts.isBindingElement(dono)) return comGuarda(dono, caminho, (c) => valoresDoElemento(dono, c))
    if (ts.isParameter(dono)) return comGuarda(dono, caminho, (c) => valoresDoParametro(dono, c))
    return ts.isVariableDeclaration(dono) && dono.initializer ? valoresDe(dono.initializer, caminho) : []
  }

  function valoresDoElemento(elemento, caminho) {
    const padrao = elemento.initializer ? valoresDe(elemento.initializer, caminho) : []
    const origem = valoresDoPadrao(elemento.parent, caminho)
    if (elemento.dotDotDotToken) return ts.isObjectBindingPattern(elemento.parent) ? [...padrao, ...origem] : padrao
    const chaves = ts.isArrayBindingPattern(elemento.parent) ? [String(elemento.parent.elements.indexOf(elemento))] : chavesDoElemento(elemento, caminho)
    return [...padrao, ...chaves.flatMap((chave) => origem.flatMap((valor) => propriedadeDoValor(valor, chave, caminho)))]
  }

  const nomesDaChave = (nome, caminho) => (ts.isComputedPropertyName(nome) ? textosDe(nome.expression, caminho) : [nome.text])
  const chavesDoElemento = (elemento, caminho) => (elemento.propertyName || ts.isIdentifier(elemento.name) ? nomesDaChave(elemento.propertyName ?? elemento.name, caminho) : [])
  const chavesDoAcesso = (no, caminho) => (ts.isPropertyAccessExpression(no) ? [no.name.text] : textosDe(no.argumentExpression, caminho))

  /** O nome é o global do Node, e não algo que o arquivo declarou. `declare const process` só dá um tipo ao global. */
  function ehGlobal(identificador) {
    const declaracoes = simboloDe(identificador)?.declarations ?? []
    return !declaracoes.some((d) => d.getSourceFile() === identificador.getSourceFile() && !ehAmbiente(d))
  }

  /** Módulos que o arquivo carrega, em qualquer sintaxe. Destino que não está escrito no código fica de fora. */
  function especificadores(fonte) {
    const achados = []
    const anotar = (no) => {
      if (no) for (const alvo of textosDe(no)) achados.push({ texto: alvo, linha: linhaDe(fonte, no) })
    }
    const visitar = (no) => {
      if (ts.isImportDeclaration(no) || ts.isExportDeclaration(no)) anotar(no.moduleSpecifier)
      else if (ts.isExternalModuleReference(no)) anotar(no.expression)
      else if (ts.isImportTypeNode(no) && ts.isLiteralTypeNode(no.argument)) anotar(no.argument.literal)
      else if (ts.isCallExpression(no)) {
        const funcoes = no.expression.kind === ts.SyntaxKind.ImportKeyword ? ['require'] : valoresDe(no.expression).map((v) => v.marca)
        if (funcoes.includes('require') || funcoes.includes('resolve')) anotar(no.arguments[0])
        if (funcoes.includes('glob')) for (const { no: lista } of valoresDe(no.arguments[0])) if (lista && ts.isArrayLiteralExpression(lista)) lista.elements.forEach(anotar)
        if (funcoes.includes('glob')) anotar(no.arguments[0])
      } else if (ts.isNewExpression(no) && no.expression.getText(fonte) === 'URL' && no.arguments?.[1]?.getText(fonte) === 'import.meta.url') {
        // new URL('./logo.svg', import.meta.url): o Vite leva o arquivo para o build.
        anotar(no.arguments[0])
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
    const ehAlvo = alvo === 'process' ? ehProcess : ehMeta
    const vale = (no) => valoresDe(no).some(ehAlvo)
    const temEnv = (chaves) => chaves.includes('env')
    /** `({ a: { env: v } } = origem)`, em qualquer nível. */
    const atribuiEnv = (padrao, origem) => ts.isObjectLiteralExpression(padrao) && padrao.properties.some((p) => {
      if (!p.name) return false
      const chaves = nomesDaChave(p.name)
      if (temEnv(chaves) && origem.some(ehAlvo)) return true
      return ts.isPropertyAssignment(p) && atribuiEnv(limpar(p.initializer), chaves.flatMap((chave) => origem.flatMap((valor) => propriedadeDoValor(valor, chave))))
    })
    const ehLeitura = (no) => {
      if (ehAcesso(no)) return temEnv(chavesDoAcesso(no)) && vale(no.expression)
      if (ts.isBindingElement(no)) return ts.isObjectBindingPattern(no.parent) && !no.dotDotDotToken && temEnv(chavesDoElemento(no)) && valoresDoPadrao(no.parent, new Set()).some(ehAlvo)
      if (ehAtribuicao(no)) return atribuiEnv(limpar(no.left), valoresDe(no.right))
      if (ts.isCallExpression(no)) return valoresDe(no.expression).some((v) => v.marca === 'Reflect.get') && temEnv(textosDe(no.arguments[1])) && vale(no.arguments[0])
      // typeof process.env, numa posição de tipo.
      if (ts.isQualifiedName(no)) return no.right.text === 'env' && ts.isIdentifier(no.left) && vale(no.left)
      if (alvo !== 'process') return false
      if (ts.isImportSpecifier(no)) return valoresDoModuloImportado(no).some(ehAlvo) && (no.propertyName ?? no.name).text === 'env'
      if (ts.isExportDeclaration(no) && no.moduleSpecifier && textosDe(no.moduleSpecifier).flatMap(valorDoModulo).some(ehAlvo)) {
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
