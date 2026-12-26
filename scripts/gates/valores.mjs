// Procura para trás: calcula o que uma expressão pode valer, sem executar nada. Segue constantes, atribuições, propriedades,
// desestruturações, parâmetros e retornos pelo símbolo que o TypeScript dá a cada nome, então respeita o escopo.
// O que não dá para saber vale DUVIDA: quem pergunta precisa saber que a lista está incompleta.
import path from 'node:path'
import ts from 'typescript'
import { criarCerteza } from './certeza.mjs'
import { criarConta, LIMITE_DE_VALORES } from './conta.mjs'
import { construtorDe, criarFluxo, DEVOLVE_A_MESMA, DEVOLVE_LISTA_COM_ELES, DEVOLVE_O_ARGUMENTO, ehEstatico, ehPrivado, temDecorador } from './fluxo.mjs'
import { guardar, indexar, nomeDoAcesso, OBJETO_GLOBAL } from './indice.mjs'
import { donoDoThis, ehAcesso, ehAmbiente, ehValorPadrao, limpar, parteDe, retornosDe, temAssercao, topoDe } from './sintaxe.mjs'
import { AUSENTE, DUVIDA, DUVIDA_DO_AS, DUVIDA_FIRME, ehClasse, ehChamadaPelaLinguagem, ehConhecido, ehDuvida, ehFirme, ehFuncao, ehLista, ehTexto, GLOBAL, INDEFINIDO, OUTRO, simbolo, valor } from './valor.mjs'

const K = ts.SyntaxKind

const podeFaltar = (v) => v === INDEFINIDO || v === OUTRO || ehDuvida(v)
const podeSerFalso = (v) => podeFaltar(v) || v.texto === '' || v.texto === '0'
// Quando o lado direito também conta, em `a ?? b`, `a || b` e nas atribuições com eles.
const PRECISA_DO_DIREITO = new Map([[K.QuestionQuestionToken, podeFaltar], [K.QuestionQuestionEqualsToken, podeFaltar], [K.BarBarToken, podeSerFalso], [K.BarBarEqualsToken, podeSerFalso]])

// De que argumento em diante o método recebe itens novos.
const ITENS_NOVOS = { push: 0, unshift: 0, fill: 0, concat: 0, with: 1, splice: 2, toSpliced: 2 }
const DEVOLVE_UM_ITEM = /^(?:at|pop|shift|find|findLast)$/
const CRIA_LISTA = /^(?:Object\.(?:keys|values|entries)|Array\.from|Promise\.all)$/
// Só dependem do texto e dos argumentos. Com tudo conhecido, quem calcula é o próprio JavaScript.
const TRANSFORMA_TEXTO = /^(?:concat|replace|replaceAll|slice|substring|toLowerCase|toUpperCase|trim|trimEnd|trimStart)$/
const LIMITE_DE_COMBINACOES = 100
const LIMITE_DE_PARTES = 1000
const LIMITE_DO_TEXTO = 10_000 // letras: nenhum nome de módulo chega perto
const DA_LINGUAGEM = /^Symbol\.(?:iterator|asyncIterator|hasInstance|isConcatSpreadable|match|matchAll|replace|search|species|split|toPrimitive|toStringTag|unscopables|dispose|asyncDispose)$/

const OPCOES = {
  allowJs: true, noResolve: true, types: [], strict: true, jsx: ts.JsxEmit.Preserve, lib: ['lib.es2023.d.ts'],
  target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
}

// Os tipos da linguagem, como Array e Readonly, são lidos uma vez só.
const daLinguagem = new Map()
function criarLeitor() {
  const leitor = ts.createCompilerHost(OPCOES)
  const ler = leitor.getSourceFile
  leitor.getSourceFile = (nome, ...resto) => {
    if (!/\/typescript\/lib\/lib\.[^/]*$/.test(nome)) return ler.call(leitor, nome, ...resto)
    if (!daLinguagem.has(nome)) daLinguagem.set(nome, ler.call(leitor, nome, ...resto))
    return daLinguagem.get(nome)
  }
  return leitor
}

/** Lê os arquivos. Só os pedidos entram: o que vem de biblioteca fica sem declaração, e é assim que se sabe que é de fora. */
export function abrirProjeto(raiz, arquivos) {
  const programa = ts.createProgram(arquivos.map((a) => path.join(raiz, a)), OPCOES, criarLeitor())
  const tipos = programa.getTypeChecker()
  const fonteDe = (arquivo) => programa.getSourceFile(path.join(raiz, arquivo))
  /** O arquivo do projeto que uma chamada carrega pelo nome. `undefined`: é um módulo de fora. */
  function arquivoDe(chamada, nome) {
    const resolvido = ts.resolveModuleName(nome, chamada.getSourceFile().fileName, OPCOES, ts.sys).resolvedModule?.resolvedFileName
    const fonte = resolvido && programa.getSourceFile(resolvido)
    const simbolo = fonte && tipos.getSymbolAtLocation(fonte)
    return simbolo && !simbolo.exports?.has('export=') ? simbolo : undefined
  }
  return { tipos, fonteDe, arquivoDe, indice: indexar(tipos, arquivos.map(fonteDe)) }
}

/** `carregados` diz que arquivos do projeto cada import(x) ou require(x) pode carregar: chamada → lista de símbolos. `vigiar` cobra o prazo. */
export function calcularValores({ tipos, indice }, carregados, vigiar = () => {}) {
  const { simboloDe, seguirAlias, ehSolto } = indice
  const conta = criarConta(DUVIDA, vigiar)

  /** A chave de uma conta que depende de duas coisas. */
  const pares = new Map()
  function par(a, b) {
    if (!pares.has(a)) pares.set(a, new Map())
    if (!pares.get(a).has(b)) pares.get(a).set(b, {})
    return pares.get(a).get(b)
  }

  // ---- Expressões ----

  /** Tudo o que a expressão pode valer. */
  function valoresDe(bruto) {
    const no = limpar(bruto)
    const valores = conta(no, () => {
      const calculados = calcular(no)
      return calculados.some(ehDuvida) ? tirarADuvida(no, calculados) : calculados
    })
    return valores.includes(DUVIDA) && temAssercao(bruto) ? [...valores, DUVIDA_DO_AS] : valores
  }

  /**
   * O tipo tira a dúvida quando só aceita textos escritos nele. Vale o tipo declarado, `nome: 'zod' | 'pino'`, e o que uma
   * comparação prova, `if (nome === 'zod')`, sobre um nome que não muda depois dela. Uma asserção não prova nada: a dúvida
   * sobre x continua em `x as 'zod'`.
   */
  function tirarADuvida(no, valores) {
    vigiar() // numa expressão enorme, a demora é do compilador
    const tipo = tipos.getTypeAtLocation(no)
    const textos = textosDoTipo(tipo)
    // Um texto qualquer só vira 'zod' numa comparação. Se adiante o tipo diz 'zod' sem ela, foi por onde o compilador não confere.
    if (!textos) return ehTextoQualquer(tipo) ? [...valores, DUVIDA_FIRME] : valores
    const simbolo = ts.isIdentifier(no) || ehAcesso(no) ? seguirAlias(simboloDe(no)) : undefined
    const doNome = simbolo && tipos.getTypeOfSymbol(simbolo)
    if (!doNome || textosDoTipo(doNome)) return temTipoEscrito(no) ? [...valores.filter((v) => v !== DUVIDA), ...textos] : valores
    const podeMudar = (d) => indice.escritas.has(d) || (indice.exportadores.has(indice.principal(d)) && !(ts.getCombinedNodeFlags(d) & ts.NodeFlags.Const))
    const muda = ehAcesso(no) || simbolo.declarations?.some(podeMudar)
    return muda || doNome.flags & ts.TypeFlags.Any ? valores : textos
  }
  /** O tipo vem de uma anotação, e não do que o compilador deduziu de um valor que ele não conferiu. */
  function temTipoEscrito(bruto, vistos = new Set()) {
    const no = limpar(bruto)
    if (vistos.has(no)) return false
    vistos.add(no)
    const escrito = (d) => {
      if (daLinguagem.has(d.getSourceFile().fileName)) return false
      if (d.type) return true
      if (ts.isBindingElement(d)) return escrito(d.parent.parent)
      if (ts.isVariableDeclaration(d)) {
        const origem = ts.isForOfStatement(d.parent.parent) ? d.parent.parent.expression : d.initializer
        return Boolean(origem) && temTipoEscrito(origem, vistos)
      }
      // Em lista.map((item) => …), o tipo do item é o da lista.
      const chamada = ts.isParameter(d) ? topoDe(d.parent).parent : undefined
      return Boolean(chamada) && ts.isCallExpression(chamada) && ehAcesso(limpar(chamada.expression)) && temTipoEscrito(limpar(chamada.expression).expression, vistos)
    }
    if (ts.isCallExpression(no)) return [tipos.getResolvedSignature(no)?.declaration].some((d) => d?.type && escrito(d))
    const simbolo = ts.isIdentifier(no) || ehAcesso(no) ? seguirAlias(simboloDe(no)) : undefined
    return simbolo ? (simbolo.declarations ?? []).some(escrito) : ts.isElementAccessExpression(no) && temTipoEscrito(no.expression, vistos)
  }
  const ehTextoQualquer = (tipo) => (tipo.isUnion() ? tipo.types : [tipo]).some((t) => t.flags & (ts.TypeFlags.String | ts.TypeFlags.Number | ts.TypeFlags.TemplateLiteral | ts.TypeFlags.StringMapping))
  /** Os valores do tipo, quando ele só aceita alguns, escritos um a um. */
  function textosDoTipo(bruto) {
    const tipo = bruto.flags & ts.TypeFlags.TypeParameter ? (tipos.getBaseConstraintOfType(bruto) ?? bruto) : bruto
    const partes = (tipo.isUnion() ? tipo.types : [tipo]).map((t) => {
      if (t.isStringLiteral() || t.isNumberLiteral()) return valor('texto', String(t.value))
      if (t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)) return INDEFINIDO
      return t.flags & (ts.TypeFlags.Null | ts.TypeFlags.BooleanLike) ? OUTRO : undefined
    })
    return partes.includes(undefined) ? undefined : partes
  }

  /** Os textos que a expressão pode valer. `undefined` na lista: ela também pode valer o que não se sabe. */
  function textosDe(no) {
    const valores = valoresDe(no)
    return valores.length === 0 ? [undefined] : [...new Set(valores.filter((v) => v !== INDEFINIDO && v !== OUTRO).map((v) => v.texto))]
  }
  /** Os nomes de propriedade que a expressão entre colchetes pode dar. `o[undefined]` lê a propriedade 'undefined'. */
  function chavesDe(no) {
    const valores = valoresDe(no)
    return valores.length === 0 ? [undefined] : [...new Set(valores.map((v) => (v === INDEFINIDO ? 'undefined' : v.texto)))]
  }
  const chavesDoAcesso = (no) => (ts.isPropertyAccessExpression(no) ? [no.name.text] : chavesDe(no.argumentExpression))
  const chavesDoNome = (nome) => (ts.isComputedPropertyName(nome) ? chavesDe(nome.expression) : [nome.text])
  const chavesDaParte = ({ indice: posicao, nome }) => (nome ? chavesDoNome(nome) : [posicao])

  function calcular(no) {
    if (ts.isStringLiteralLike(no) || ts.isNumericLiteral(no)) return [valor('texto', no.text)]
    if (ts.isTemplateExpression(no)) return colar([[valor('texto', no.head.text)], ...no.templateSpans.flatMap((s) => [valoresDe(s.expression), [valor('texto', s.literal.text)]])])
    if (ts.isBinaryExpression(no)) return daOperacao(no)
    if (ts.isConditionalExpression(no)) return [...valoresDe(no.whenTrue), ...valoresDe(no.whenFalse)]
    if (ts.isObjectLiteralExpression(no) || ts.isArrayLiteralExpression(no) || ts.isFunctionLike(no)) return [valor('no', no)]
    if (ts.isClassExpression(no)) return [valor('membros', simboloDaClasse(no))]
    if (ts.isCallExpression(no)) return daChamada(no)
    if (ts.isNewExpression(no)) return valoresDe(no.expression).flatMap((v) => (ehClasse(v) ? [valor('instancia', v.membros), ...(trocaOQueCria(v.membros.valueDeclaration) ? [DUVIDA] : [])] : [DUVIDA]))
    if (DA_LINGUAGEM.test(nomeGlobal(no))) return [simbolo(nomeGlobal(no))]
    if (ehAcesso(no)) return ler(valoresDe(no.expression), chavesDoAcesso(no), no.expression)
    if (ts.isVoidExpression(no)) return [INDEFINIDO]
    if (no.kind === K.ThisKeyword) return doThis(no)
    if (no.kind === K.SuperKeyword) return doSuper(no)
    if ([K.NullKeyword, K.TrueKeyword, K.FalseKeyword].includes(no.kind)) return [OUTRO]
    if (!ts.isIdentifier(no) || ehSolto(no)) return [no.text === 'undefined' ? INDEFINIDO : ts.isIdentifier(no) && OBJETO_GLOBAL.includes(no.text) ? GLOBAL : DUVIDA]
    return doSimbolo(simboloDe(no))
  }

  const ehNumero = (no) => (tipos.getTypeAtLocation(no).flags & ts.TypeFlags.NumberLike) !== 0

  /** O que o valor vira dentro de um texto. Nenhum, se não dá para saber. */
  const comoTexto = (v) => (ehTexto(v) ? [v.texto] : v === INDEFINIDO ? ['undefined'] : v === OUTRO ? ['null', 'true', 'false'] : [])
  /** Junta os textos possíveis de cada parte. */
  function colar(partes) {
    let colados = ['']
    let certo = partes.flat().every((v) => comoTexto(v).length > 0)
    for (const valores of partes) {
      const fins = valores.flatMap(comoTexto)
      const juntos = [...new Set(colados.flatMap((a) => fins.map((b) => a + b)))]
      colados = juntos.filter((t) => t.length <= LIMITE_DO_TEXTO).slice(0, LIMITE_DE_VALORES)
      if (colados.length < juntos.length) certo = false
    }
    return [...colados.map((t) => valor('texto', t)), ...(certo ? [] : [DUVIDA]), ...partes.flat().filter((v) => ehFirme(v))]
  }

  function daOperacao(no) {
    const { left: esquerdo, right: direito, operatorToken: { kind: operador } } = no
    // Número somado com número não é texto colado.
    if (operador === K.PlusToken) return [...colar([valoresDe(esquerdo), valoresDe(direito)]), ...(tipos.getTypeAtLocation(no).flags & ts.TypeFlags.StringLike ? [] : [DUVIDA])]
    if (operador === K.CommaToken || operador === K.EqualsToken) return valoresDe(direito)
    if (operador === K.AmpersandAmpersandToken) return [...valoresDe(esquerdo).filter(podeSerFalso), ...valoresDe(direito)]
    const precisa = PRECISA_DO_DIREITO.get(operador)
    // Comparação dá true ou false; o resto é conta.
    if (!precisa) return [tipos.getTypeAtLocation(no).flags & ts.TypeFlags.BooleanLike ? OUTRO : DUVIDA]
    const valores = valoresDe(esquerdo)
    return valores.some(precisa) || !certo(esquerdo) ? [...valores.filter((v) => v !== INDEFINIDO), ...valoresDe(direito)] : valores
  }

  // ---- Nomes e declarações ----

  function doSimbolo(simbolo) {
    const alvo = seguirAlias(simbolo)
    const declaracoes = alvo?.declarations ?? []
    if (declaracoes.length === 0) return [DUVIDA]
    const { valueDeclaration: d } = alvo
    if (d && (ts.isClassLike(d) || ts.isEnumDeclaration(d) || ts.isModuleDeclaration(d) || ts.isSourceFile(d))) return [valor('membros', alvo), ...(indice.escritas.get(d) ?? []).flatMap(daOrigem)]
    // Das assinaturas de uma função sobrecarregada, só a que tem corpo é executada.
    const comCorpo = declaracoes.filter((d) => !ts.isFunctionLike(d) || d.body)
    return (comCorpo.length > 0 ? comCorpo : declaracoes).flatMap(daDeclaracao)
  }

  const daDeclaracao = (d) => conta(d, () => {
    const escritos = (indice.escritas.get(d) ?? []).flatMap(daOrigem)
    const inicial = (no) => (no ? valoresDe(no) : [INDEFINIDO])
    if (ts.isVariableDeclaration(d)) {
      const laco = d.parent.parent
      if (ts.isCatchClause(d.parent) || ehAmbiente(d)) return [DUVIDA]
      if (ts.isForInStatement(laco)) return [...valoresDe(laco.expression).flatMap(nomesEm), ...escritos]
      return [...(ts.isForOfStatement(laco) ? itensDe(laco.expression) : inicial(d.initializer)), ...escritos, ...postoNoArquivo(d)]
    }
    if (ts.isBindingElement(d)) return [...daParte(d, daDeclaracao(d.parent.parent), d.parent), ...escritos]
    if (ts.isParameter(d)) return [...doParametro(d), ...escritos]
    if (ts.isPropertyDeclaration(d)) {
      const preenchidoFora = d.exclamationToken || temDecorador(d) || ehAmbiente(d) || (ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Abstract) !== 0
      return [...(preenchidoFora ? [DUVIDA] : []), ...inicial(d.initializer)]
    }
    if (ts.isPropertyAssignment(d) || ts.isExportAssignment(d) || (ts.isEnumMember(d) && d.initializer)) return valoresDe(d.initializer ?? d.expression)
    if (ts.isShorthandPropertyAssignment(d)) return valoresDe(d.name)
    if (ts.isSetAccessor(d)) return []
    if (ts.isGetAccessor(d) && d.body) return retornos(d)
    return ts.isFunctionLike(d) && d.body ? [valor('no', d), ...escritos] : [DUVIDA]
  })

  /** `require('./m').nome = x` troca o que o arquivo ou o namespace exporta. */
  const postoNoArquivo = (d) => (indice.exportadores.get(indice.principal(d)) ?? []).flatMap(({ dono, simbolo, nome }) => fluxo.mudancasEm(valor('membros', simbolo))
    .flatMap((mudanca) => posto(mudanca, nome, !ts.isModuleDeclaration(dono))))

  /** O que uma atribuição entrega, como indice.mjs a anotou. */
  function daOrigem(origem) {
    if (origem.apaga) return [INDEFINIDO]
    if (origem.itemDe) return itensDe(origem.itemDe)
    if (origem.parte) return daParte(origem.parte, daOrigem(origem.de), origem.parte.parent)
    return origem.de ? valoresDe(origem.de) : [DUVIDA]
  }

  /** O que uma parte de `{ a, b: c = 1, ...resto }` ou `[a, , b]` recebe. */
  function daParte(no, origens, lugar) {
    const parte = parteDe(no)
    // `...resto` é outro objeto, com o que sobrou do primeiro.
    return parte.resto ? [valor('resto', no)] : comPadrao(lidosPor(parte, origens, lugar), parte.padrao, () => parteCerta(no))
  }
  /** O mesmo, sem o valor padrão. `[a] = x` percorre x: se ele não é uma lista, tem um iterador próprio, que não se segue aqui. */
  const lidosPor = (parte, origens, lugar) => ler(parte.nome ? origens : origens.map((v) => (ehLista(v) || v === INDEFINIDO ? v : DUVIDA)), chavesDaParte(parte), lugar)
  /** O valor padrão entra no lugar de `undefined`. Só fica de fora quando é certo que o valor está lá. */
  const naoFalta = (valores) => valores.length > 0 && !valores.some((v) => v === INDEFINIDO || ehDuvida(v))
  const comPadrao = (valores, padrao, provado) => (padrao && !(provado() && naoFalta(valores)) ? [...valores.filter((v) => v !== INDEFINIDO), ...valoresDe(padrao)] : valores)

  /** O lado direito de `a ?? b` e `a || b`, ou o valor padrão de uma parte ou de um parâmetro, que com certeza nunca é usado. */
  function sobra(no) {
    const operador = ts.isBinaryExpression(no) && !ehValorPadrao(no) ? no.operatorToken.kind : undefined
    if (operador) return PRECISA_DO_DIREITO.has(operador) && certo(no.left) && !valoresDe(no.left).some(PRECISA_DO_DIREITO.get(operador))
    if (ts.isParameter(no)) return parametroCerto(no) && naoFalta(doParametro(no, false))
    const parte = ehValorPadrao(no) && ts.isPropertyAssignment(no.parent) ? no.parent : no
    const origens = ts.isBindingElement(no) ? daDeclaracao(no.parent.parent) : daOrigem(indice.origens.get(parte) ?? {})
    return parteCerta(parte) && naoFalta(lidosPor(parteDe(parte), origens, parte.parent))
  }

  // ---- Propriedades ----

  /** O que se lê de `origem.chave`, para cada origem e cada chave possíveis. */
  function ler(origens, chaves, lugar) {
    const lidos = chaves.flatMap((chave) => {
      // Do que não se conhece ainda se sabe o tipo declarado: ele diz o que a propriedade deve ser, mas não tira a dúvida.
      const declarada = origens.includes(DUVIDA) && chave !== undefined && tipos.getTypeAtLocation(lugar).getProperty(chave)
      return [...origens.flatMap((v) => propriedade(v, chave)), ...(declarada ? doSimbolo(declarada) : [])]
    })
    return lidos.map((v) => (v === AUSENTE ? INDEFINIDO : v))
  }

  /** A propriedade `chave` de um valor: o que ela recebe na criação e depois. Chave `undefined` é a que não se sabe: conta qualquer uma. */
  function propriedade(v, chave) {
    if (v === INDEFINIDO || ehFirme(v)) return [v]
    if (v === GLOBAL && OBJETO_GLOBAL.includes(chave)) return [v]
    if (!ehConhecido(v)) return [DUVIDA]
    return conta(par(v, chave), () => {
      const daCriacao = v.entrada ? daEntrada(v, chave) : v.resto ? doResto(v, chave) : !v.no ? doMembro(v, chave) : ehLista(v) ? daLista(v.no, chave) : doObjeto(v.no, chave)
      return [...daCriacao, ...fluxo.mudancasEm(v).flatMap((mudanca) => posto(mudanca, chave, ehProtegido(v, chave)))]
    })
  }

  const declaracoesDe = (v, chave) => ((v.instancia || v.membros) && chave !== undefined ? membros(v, chave).flatMap((s) => s.valueDeclaration ?? []) : [])

  /** Só a classe lê e troca um campo private, e ela está à vista. De fora, o compilador só deixa entre colchetes ou num `any`. */
  const ehPrivada = (v, chave) => declaracoesDe(v, chave).some((d) => ehPrivado(d) && !alcancadoPorFora(d, chave))
  function alcancadoPorFora(d, chave) {
    const classe = ts.findAncestor(d, ts.isClassLike)
    const ehDele = (no) => {
      if (ts.isElementAccessExpression(no) && ehNumero(no.argumentExpression)) return false
      const tipo = tipos.getTypeAtLocation(ehAcesso(no) ? no.expression : no.parent)
      return (tipo.flags & ts.TypeFlags.Any) !== 0 || (ts.isElementAccessExpression(no) && tipo.getProperty(chave)?.valueDeclaration === d)
    }
    return !chave.startsWith('#') && acessosA(chave).some((no) => !ts.findAncestor(no, (n) => n === classe) && ehDele(no))
  }
  const acessosA = (chave) => [chave, undefined].flatMap((nome) => indice.acessos.get(nome) ?? [])

  /** O compilador não deixa trocar um readonly, um `as const`, um enum nem o que um arquivo exporta. */
  function ehProtegido(v, chave) {
    if (v.membros && !ehClasse(v)) return !ts.isModuleDeclaration(v.membros.valueDeclaration)
    if (ehPrivada(v, chave)) return true
    const fixo = ehConstante(v) || declaracoesDe(v, chave).some((d) => (ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Readonly) !== 0)
    const chaves = chave === undefined ? (v.no?.properties ?? []).map((p) => p.name?.text) : [chave]
    return fixo && !chaves.some(trocadaPorFora)
  }
  /** Há uma escrita nessa propriedade de um objeto que não se sabe qual é. Pode ser este, com um tipo mais largo. */
  const trocadaPorFora = (chave) => acessosA(chave).some((no) => {
    if (!ehAcesso(no) || !indice.origens.has(no)) return false
    const outraPosicao = ts.isElementAccessExpression(no) && ehNumero(no.argumentExpression) && !podeSerPosicao(chave)
    return !outraPosicao && valoresDe(no.expression).some(ehDuvida)
  })
  function ehConstante({ no }) {
    for (let dono = no; dono; dono = dono.parent) {
      if (ts.isAsExpression(dono) && ts.isConstTypeReference(dono.type)) return true
      if (!ts.isObjectLiteralExpression(dono) && !ts.isArrayLiteralExpression(dono) && !ts.isPropertyAssignment(dono) && limpar(dono) === dono) return false
    }
    return false
  }

  /** O que uma mudança, como as de fluxo.mjs, pode pôr na propriedade. No que está protegido, só conta a que se vê. */
  function posto({ escrita, mexida, mistura, citado, fuga }, chave, protegido) {
    if (escrita) {
      const chaves = chavesDoAcesso(escrita)
      if (chaves.includes('__proto__')) return [DUVIDA]
      if (chave !== undefined && !chaves.some((k) => k === undefined || k === chave)) return []
      const postos = daOrigem(indice.origens.get(escrita))
      return postos.some(ehDuvida) && ehTextoQualquer(tipos.getTypeAtLocation(escrita)) ? [...postos, DUVIDA_FIRME] : postos
    }
    if (mexida) {
      const metodo = limpar(mexida.expression)
      const [nome] = chavesDoAcesso(metodo) // conhecido, mesmo quando calculado: é por ele que se sabe que a lista muda
      return !podeSerPosicao(chave) ? [] : [...mexida.arguments.slice(ITENS_NOVOS[nome] ?? Infinity).flatMap(doItem), ...itensDe(metodo.expression)]
    }
    if (mistura) {
      const postos = mistura.arguments.slice(1).flatMap((no) => espalhado(no, chave)).filter((v) => v !== AUSENTE)
      return postos.some(ehDuvida) ? [...postos, DUVIDA_FIRME] : postos // o compilador não confere o que Object.assign põe
    }
    // spyOn(o, 'm') e Object.defineProperty(o, 'm', …) dizem em que propriedade mexem.
    if (citado) return chave === undefined || fluxo.chavesCitadas(citado).some((citada) => citada === undefined || citada === chave) ? [DUVIDA, DUVIDA_FIRME] : []
    const daLinguagem = fuga && ts.isCallExpression(fuga) && /^(?:Object|Reflect)\./.test(nomeGlobal(fuga.expression))
    if (daLinguagem) return [DUVIDA, DUVIDA_FIRME]
    return protegido && fuga ? [] : [DUVIDA]
  }

  /** De trás para a frente: vale a última definição, e a anterior só conta se a última puder faltar. */
  function doObjeto(no, chave) {
    // Um objeto com `then` pode virar outra coisa num await; toString, constructor e o que vier de __proto__ são herdados.
    const aMais = no.properties.some((p) => p.name && chavesDoNome(p.name).includes('then')) ? [DUVIDA] : []
    const achados = []
    for (const p of [...no.properties].reverse()) {
      const valores = daDefinicao(p, chave)
      achados.push(...valores.filter((v) => v !== AUSENTE))
      if (!valores.includes(AUSENTE)) return [...achados, ...aMais]
    }
    return [...achados, ...aMais, chave in {} || no.properties.some((p) => p.name?.text === '__proto__') ? DUVIDA : AUSENTE]
  }

  function daDefinicao(p, chave) {
    if (ts.isSpreadAssignment(p)) return espalhado(p.expression, chave)
    const nomes = chavesDoNome(p.name)
    if (ts.isSetAccessor(p) || (chave !== undefined && !nomes.includes(chave) && !nomes.includes(undefined))) return [AUSENTE]
    const valores = ts.isPropertyAssignment(p) ? valoresDe(p.initializer) : ts.isShorthandPropertyAssignment(p) ? valoresDe(p.name) : ts.isGetAccessor(p) ? retornos(p) : [valor('no', p)]
    return chave !== undefined && nomes.length === 1 && nomes[0] === chave ? valores : [...valores, AUSENTE]
  }
  /** O que `...x` põe na propriedade. Só é certo que põe se dá para ver x inteiro. */
  function espalhado(no, chave) {
    const valores = valoresDe(no).flatMap((v) => (v === INDEFINIDO || v === OUTRO ? [AUSENTE] : propriedade(v, chave)))
    return leituraCerta(no, [chave]) ? valores : [...valores, AUSENTE]
  }
  /** A parte do objeto define mesmo a propriedade, e fica no lugar do que veio antes. Um `set` só acompanha o `get`. */
  function defineMesmo(parte, chave) {
    if (ts.isSetAccessor(parte)) return false
    if (ts.isSpreadAssignment(parte)) {
      const valores = espalhado(parte.expression, chave)
      return valores.length > 0 && !valores.includes(AUSENTE)
    }
    const nomes = chavesDoNome(parte.name)
    return nomes.length === 1 && nomes[0] === chave
  }

  const podeSerPosicao = (chave) => chave === undefined || /^\d+$/.test(chave)
  function daLista(no, chave) {
    if (!podeSerPosicao(chave)) return [DUVIDA]
    if (ts.isCallExpression(no)) return [...itensCriados(no, chave), AUSENTE]
    const ateLa = no.elements.slice(0, Number(chave) + 1)
    if (chave === undefined || ateLa.some(ts.isSpreadElement)) return [...no.elements.flatMap(doItem), AUSENTE]
    const item = no.elements[chave]
    return item && !ts.isOmittedExpression(item) ? valoresDe(item) : [AUSENTE]
  }
  const doItem = (no) => (ts.isSpreadElement(no) ? itensDe(no.expression) : ts.isOmittedExpression(no) ? [] : valoresDe(no))
  /** O que cada volta de um laço pela lista pode receber. */
  const itensDe = (no) => valoresDe(no).flatMap((v) => (ehLista(v) ? propriedade(v, undefined).filter((i) => i !== AUSENTE) : [ehDuvida(v) ? v : DUVIDA]))

  /** Os itens da lista que a chamada cria: lista.map(f), Object.values(o)… */
  function itensCriados(chamada, chave) {
    const alvo = limpar(chamada.expression)
    const [primeiro] = chamada.arguments
    const nome = nomeGlobal(alvo)
    if (nome === 'Object.keys') return valoresDe(primeiro).flatMap(nomesEm)
    if (nome === 'Object.values') return valoresDe(primeiro).flatMap((v) => propriedade(v, undefined)).filter((v) => v !== AUSENTE)
    if (nome === 'Object.entries') return [valor('entrada', chamada)]
    if (nome === 'Promise.all') return valoresDe(primeiro).flatMap((v) => (ehLista(v) ? propriedade(v, chave) : [DUVIDA]))
    if (nome === 'Array.from') return itensDe(primeiro)
    const metodo = nomeDoAcesso(alvo)
    if (metodo === 'map') return valoresDe(primeiro).flatMap((f) => (ehFuncao(f) ? retornos(f.no) : [DUVIDA]))
    const novos = chamada.arguments.slice(ITENS_NOVOS[metodo] ?? Infinity)
    // concat junta listas ou valores.
    return [...itensDe(alvo.expression), ...novos.flatMap((no) => (metodo === 'concat' ? valoresDe(no).flatMap((v) => (ehLista(v) ? itensDe(no) : [v])) : doItem(no)))]
  }

  /** O par [chave, valor] de Object.entries. */
  function daEntrada({ entrada }, chave) {
    if (!podeSerPosicao(chave)) return [DUVIDA]
    const donos = valoresDe(entrada.arguments[0])
    return [...(chave === '1' ? [] : donos.flatMap(nomesEm)), ...(chave === '0' ? [] : donos.flatMap((v) => propriedade(v, undefined)).filter((v) => v !== AUSENTE))]
  }

  /** Os nomes das propriedades do objeto, como Object.keys e for...in os dão. */
  const nomesEm = (v) => conta(par(v, nomesEm), () => {
    if (v.membros && v.membros.flags & ts.SymbolFlags.Enum) return membros(v, undefined).map((s) => valor('texto', s.name))
    if (!v.no || !ts.isObjectLiteralExpression(v.no) || v.no.properties.some((p) => p.name?.text === '__proto__')) return [DUVIDA]
    const doCodigo = (nomes) => nomes.map((nome) => (nome === undefined ? DUVIDA : valor('texto', nome)))
    const proprios = v.no.properties.flatMap((p) => (ts.isSpreadAssignment(p) ? valoresDe(p.expression).flatMap(nomesEm) : doCodigo(chavesDoNome(p.name))))
    const depois = fluxo.mudancasEm(v).flatMap(({ escrita, citado, mistura }) => {
      if (escrita) return doCodigo(chavesDoAcesso(escrita))
      if (citado) return doCodigo(fluxo.chavesCitadas(citado))
      return mistura ? mistura.arguments.slice(1).flatMap((no) => valoresDe(no).flatMap(nomesEm)) : [DUVIDA]
    })
    return [...proprios, ...depois]
  })

  /** O que sobra em `...resto`: do objeto ou da lista que a desestruturação lê, ou dos argumentos. */
  function doResto(v, chave) {
    const { resto: no } = v
    if (ehLista(v) && !podeSerPosicao(chave)) return [DUVIDA]
    if (ts.isParameter(no)) return chamadasDe(no.parent).flatMap((uso) => recebido(uso, posicaoDe(no), chave))
    const partes = no.parent.elements ?? no.parent.properties
    const origens = ts.isBindingElement(no) ? daDeclaracao(no.parent.parent) : daOrigem(indice.origens.get(no))
    if (ehLista(v)) return origens.flatMap((o) => propriedade(o, chave && String(Number(chave) + partes.indexOf(no))))
    // O que saiu com nome próprio não está no resto.
    const saiu = (parte) => parte !== no && chavesDaParte(parteDe(parte)).every((k) => k === chave)
    return chave !== undefined && partes.some(saiu) ? [AUSENTE] : origens.flatMap((o) => propriedade(o, chave))
  }

  function membros(v, chave) {
    const tipo = v.instancia ? tipos.getDeclaredTypeOfSymbol(v.instancia) : tipos.getTypeOfSymbol(v.membros)
    if (chave === undefined) return tipo.getProperties()
    // O TypeScript guarda #campo com outro nome.
    const simbolo = chave.startsWith('#') ? tipo.getProperties().find((s) => s.valueDeclaration?.name?.text === chave) : tipo.getProperty(chave)
    return simbolo ? [simbolo] : []
  }
  function doMembro(v, chave) {
    if (v.instancia && (chave === 'constructor' || chave === '__proto__')) return [chave === 'constructor' ? valor('membros', v.instancia) : v]
    if (ehClasse(v) && chave === 'prototype') return [valor('instancia', v.membros)]
    const simbolos = membros(v, chave)
    const classe = (v.instancia ?? v.membros).valueDeclaration
    return [...simbolos.flatMap(doSimbolo), ...(chave !== undefined && simbolos.length > 0 && !indice.baseEmDuvida(classe) ? [] : [DUVIDA])]
  }

  // ---- Funções ----

  /** O nome de uma função que o projeto não declara, como Object.keys. */
  function nomeGlobal(bruto) {
    const no = limpar(bruto)
    if (ts.isIdentifier(no)) return ehSolto(no) ? no.text : undefined
    const nome = ehAcesso(no) ? nomeDoAcesso(no) : undefined
    const base = nome && nomeGlobal(no.expression)
    return base && (/^(?:globalThis|global|window|self)$/.test(base) ? nome : `${base}.${nome}`)
  }

  /** O código em volta pode rodar mais de uma vez. */
  const criaVarios = (no) => Boolean(ts.findAncestor(no, (n) => ts.isFunctionLike(n) || ts.isIterationStatement(n, false) || (ts.isPropertyDeclaration(n) && !ehEstatico(n))))

  function daChamada(no) {
    const alvo = limpar(no.expression)
    const [primeiro, segundo] = no.arguments
    const nome = nomeGlobal(alvo) ?? ''
    if (carregados.has(no)) return carregados.get(no).map((arquivo) => (arquivo ? valor('membros', arquivo) : DUVIDA))
    if (alvo.kind === K.ImportKeyword) return [DUVIDA]
    if (primeiro && DEVOLVE_O_ARGUMENTO.test(nome)) return valoresDe(primeiro)
    if (CRIA_LISTA.test(nome) && no.arguments.length === 1) return [valor('no', no)]
    // Um símbolo só é igual a ele mesmo: como chave, é um nome que nenhum texto dá. Criado numa função ou num laço, há mais de um.
    if (nome === 'Symbol') return [criaVarios(no) ? DUVIDA : simbolo(`${no.pos} ${no.getSourceFile().fileName}`)]
    if (primeiro && nome === 'Symbol.for') return chavesDe(primeiro).map((texto) => (texto === undefined ? DUVIDA : simbolo(`for ${texto}`)))
    if (no.arguments.length === 2 && nome === 'Reflect.get') return ler(valoresDe(primeiro), chavesDe(segundo), primeiro)
    if (nome === 'String' && no.arguments.length === 1) return colar([valoresDe(primeiro)])
    const metodo = ehAcesso(alvo) ? nomeDoAcesso(alvo) : undefined
    return valoresDe(alvo).flatMap((v) => {
      if (ehFuncao(v)) return retornos(v.no)
      if (v === INDEFINIDO || ehFirme(v)) return [v]
      if (metodo === 'join') return valoresDe(alvo.expression).flatMap((lista) => juntar(lista, primeiro))
      if (TRANSFORMA_TEXTO.test(metodo) && valoresDe(alvo.expression).some((dono) => dono.texto !== undefined)) return transformar(metodo, [alvo.expression, ...no.arguments].map(valoresDe))
      if (metodo === 'then') return doThen(alvo.expression, primeiro, segundo)
      if (metodo === 'valueOf') return valoresDe(alvo.expression)
      // f.bind(x) é a própria f, com o `this` decidido.
      if (metodo === 'bind' && no.arguments.length <= 1) return valoresDe(alvo.expression).map((f) => (ehFuncao(f) ? f : DUVIDA))
      if (!metodo || !valoresDe(alvo.expression).every(ehLista)) return [DUVIDA]
      if (DEVOLVE_A_MESMA.test(metodo)) return valoresDe(alvo.expression)
      if (DEVOLVE_UM_ITEM.test(metodo)) return [...itensDe(alvo.expression), INDEFINIDO]
      return metodo === 'map' || DEVOLVE_LISTA_COM_ELES.test(metodo) ? [valor('no', no)] : [DUVIDA]
    })
  }
  /** Cada combinação do que as partes podem valer. Um texto que cresce sozinho, como em `x = x.concat('a')`, vira dúvida. */
  function combinar(brutas) {
    const listas = brutas.map((valores) => (valores.length > 0 ? valores : [DUVIDA]))
    if (listas.length > LIMITE_DE_PARTES || listas.reduce((total, valores) => total * valores.length, 1) > LIMITE_DE_COMBINACOES) return [[DUVIDA]]
    return listas.reduce((feitas, valores) => feitas.flatMap((feita) => valores.map((v) => [...feita, v])), [[]])
  }
  function comTextos(partes, calcular) {
    if (!partes.every(ehTexto)) return DUVIDA
    const texto = calcular(partes.map((v) => v.texto))
    return texto.length > LIMITE_DO_TEXTO ? DUVIDA : valor('texto', texto)
  }
  /** `['a', 'b'].join('/')`. A ordem e a quantidade contam, então só vale uma lista escrita ali e que ninguém muda. */
  function juntar(lista, separador) {
    const { no } = lista
    if (!no || !ts.isArrayLiteralExpression(no) || no.elements.some((e) => ts.isSpreadElement(e) || ts.isOmittedExpression(e)) || fluxo.mudancasEm(lista).length > 0) return [DUVIDA]
    // undefined vira texto vazio, ou a vírgula, se é o separador.
    const semUndefined = (valores, texto) => valores.map((v) => (v === INDEFINIDO ? valor('texto', texto) : v))
    const partes = [semUndefined(separador ? valoresDe(separador) : [INDEFINIDO], ','), ...no.elements.map((e) => semUndefined(valoresDe(e), ''))]
    return combinar(partes).map((textos) => comTextos(textos, ([entre, ...itens]) => itens.join(entre)))
  }
  /** `texto.metodo(…)`. Com `?.`, o que era undefined continua undefined. */
  const transformar = (metodo, listas) => combinar(listas).map((partes) => (partes[0] === INDEFINIDO ? INDEFINIDO : comTextos(partes, ([texto, ...resto]) => texto[metodo](...resto))))
  /** `promessa.then(f, g)` vale o que f ou g devolve. Sem f, a promessa segue como está. */
  function doThen(promessa, f, g) {
    const de = (no, semFuncao) => (no ? valoresDe(no) : [INDEFINIDO]).flatMap((v) => (ehFuncao(v) ? retornos(v.no) : v === INDEFINIDO || v === OUTRO ? semFuncao() : [DUVIDA]))
    return [...de(f, () => valoresDe(promessa)), ...de(g, () => [])]
  }

  /** O construtor da classe, ou de uma que ela estende, tem um return com valor. */
  function trocaOQueCria(classe) {
    const construtor = construtorDe(classe)
    const base = indice.baseDe(classe)
    return Boolean((construtor && retornosDe(construtor).some(Boolean)) || (base && trocaOQueCria(base)))
  }

  /** O que a função devolve. */
  const retornos = (funcao) => (funcao.asteriskToken || !funcao.body ? [DUVIDA] : retornosDe(funcao).flatMap((no) => (no ? valoresDe(no) : [INDEFINIDO])))

  function doParametro(parametro, comOPadrao = true) {
    const funcao = parametro.parent
    if (!funcao.body) return [DUVIDA]
    if (parametro.dotDotDotToken) return [valor('resto', parametro)]
    // O que um `set nome(x)` recebe é o que se atribui à propriedade.
    if (ts.isSetAccessor(funcao)) return [DUVIDA, ...[...indice.origens].flatMap(([alvo, origem]) => (nomeDoAcesso(alvo) === funcao.name.text ? daOrigem(origem) : []))]
    const recebidos = chamadasDe(funcao).flatMap((uso) => recebido(uso, posicaoDe(parametro)))
    return comOPadrao ? comPadrao(recebidos, parametro.initializer, () => parametroCerto(parametro)) : recebidos
  }
  /** Os usos da função. Se não há nenhum, quem a chama é alguém que não se vê. */
  function chamadasDe(funcao) {
    const usos = fluxo.usosDaFuncao(funcao)
    return usos.length === 0 ? [DUVIDA] : usos
  }
  const posicaoDe = (parametro) => parametro.parent.parameters.filter((p) => p.name.getText() !== 'this').indexOf(parametro)

  /** O que um uso da função põe no parâmetro da posição, ou no item `doResto` dele: todos, se for `undefined`. */
  function recebido({ chamada, entregue, presa }, posicao, doResto = '0') {
    if (presa) return [] // quem chama o que f.bind(x) devolve já é outro uso
    const [de, ate] = doResto === undefined ? [posicao, Infinity] : [posicao + Number(doResto), posicao + Number(doResto) + 1]
    if (entregue) {
      const alvo = limpar(entregue.expression)
      const itens = () => itensDe(alvo.expression)
      const lista = () => valoresDe(alvo.expression)
      const naoSei = () => [DUVIDA]
      const daPosicao = { then: [lista], reduce: [naoSei, itens, naoSei, lista], reduceRight: [naoSei, itens, naoSei, lista] }[nomeDoAcesso(alvo)] ?? [itens, naoSei, lista]
      return daPosicao.slice(de, ate).flatMap((valores) => valores())
    }
    const argumentos = [...(chamada?.arguments ?? [])]
    if (!chamada || argumentos.slice(0, Math.min(ate, argumentos.length)).some(ts.isSpreadElement)) return [DUVIDA]
    return argumentos.length > de ? argumentos.slice(de, ate).flatMap(valoresDe) : [INDEFINIDO]
  }

  const simboloDaClasse = (classe) => tipos.getTypeAtLocation(classe).symbol
  /** A classe, ou um objeto dela, ou o enum da declaração, como dono de propriedades. */
  const donoDe = (d, comoObjeto = false) => valor(comoObjeto ? 'instancia' : 'membros', ts.isClassLike(d) ? simboloDaClasse(d) : tipos.getSymbolAtLocation(d.name))

  function doThis(no) {
    const funcao = donoDoThis(no)
    const dono = funcao.parent
    const podeSerChamada = ts.isMethodDeclaration(funcao) || ts.isFunctionExpression(funcao) || ts.isFunctionDeclaration(funcao)
    if (dono && ts.isClassLike(dono)) {
      const daClasse = [dono, ...fluxo.descendentes(dono)].map((classe) => donoDe(classe, !ehEstatico(funcao)))
      // O método só chamado com ponto é de um objeto da classe. Lido sem chamar, ele pode ir para outro objeto ou para um f.call(x).
      const nome = podeSerChamada && funcao.name
      const usos = nome && (ts.isComputedPropertyName(nome) || indice.lidosSemChamar.has(nome.text) || indice.lidosSemChamar.has(undefined)) ? fluxo.usosSemThis(funcao) : []
      return [...daClasse, ...usos.flatMap((uso) => (uso.chamada ? receptorDe(uso).filter((v) => !ehDuvida(v)) : receptorDe(uso)))]
    }
    // Quem chama com ponto diz de quem é o `this`. Sem isso, ele é do objeto em que o código está.
    const usos = podeSerChamada ? fluxo.usosSemThis(funcao) : []
    if (usos.length > 0) return [...usos.flatMap(receptorDe), ...donoPelaLinguagem(funcao)]
    return [dono && ts.isObjectLiteralExpression(dono) ? valor('no', dono) : DUVIDA]
  }
  /** O objeto em que a função está escrita com um nome como toString: a linguagem a chama nele, sem que se veja a chamada. */
  function donoPelaLinguagem(funcao) {
    const parte = ts.isMethodDeclaration(funcao) ? funcao : topoDe(funcao).parent
    if (!(ts.isMethodDeclaration(parte) || ts.isPropertyAssignment(parte) || ts.isPropertyDeclaration(parte)) || !chavesDoNome(parte.name).some(ehChamadaPelaLinguagem)) return []
    return [ts.isClassLike(parte.parent) ? donoDe(parte.parent, !ehEstatico(parte)) : valor('no', parte.parent)]
  }
  function receptorDe(uso) {
    if (!uso.chamada) return thisDado(uso) ?? [DUVIDA]
    const alvo = limpar(uso.chamada.expression)
    if (ts.isNewExpression(uso.chamada)) return [DUVIDA]
    return ehAcesso(alvo) ? valoresDe(alvo.expression) : [INDEFINIDO]
  }
  /** O `this` dado à função em f.call(x), f.bind(x), Reflect.apply(f, x) e lista.map(f, x). */
  function thisDado({ entregue, presa, fuga }) {
    if (presa) return presa.arguments[0] ? valoresDe(presa.arguments[0]) : [INDEFINIDO]
    if (entregue) return entregue.arguments[1] ? valoresDe(entregue.arguments[1]) : [INDEFINIDO]
    if (fuga && ts.isCallExpression(fuga)) return nomeGlobal(fuga.expression) === 'Reflect.apply' ? valoresDe(fuga.arguments[1]) : undefined
    const chamada = fuga && ehAcesso(fuga) ? topoDe(fuga).parent : undefined
    if (!chamada) return undefined
    return ts.isCallExpression(chamada) && chamada.arguments[0] ? valoresDe(chamada.arguments[0]) : [DUVIDA]
  }
  function doSuper(no) {
    const classe = ts.findAncestor(no, ts.isClassLike)
    const base = indice.baseDe(classe)
    return [...(base ? [donoDe(base, !ehEstatico(donoDoThis(no)))] : []), ...(base && !indice.baseEmDuvida(classe) ? [] : [DUVIDA])]
  }

  // Cada arquivo do projeto e as chamadas, import(x) ou require(x), que o carregam.
  const quemCarrega = new Map()
  for (const [chamada, simbolos] of carregados) for (const s of simbolos) if (s) guardar(quemCarrega, s.valueDeclaration, chamada)
  const carregamDe = (d) => quemCarrega.get(d) ?? []

  const fluxo = criarFluxo({ indice, conta, par, valoresDe, chavesDe, chavesDoAcesso, chavesDoNome, chavesDaParte, nomeGlobal, ehNumero, carregamDe, propriedade, ehPrivada, donoDe, vemDeFora: indice.vemDeFora, sobra, defineMesmo, retornos, daOrigem })
  const { certo, leituraCerta, parteCerta, parametroCerto } = criarCerteza({ indice, conta, par, valoresDe, chavesDoAcesso, chavesDoNome, chavesDaParte, posicaoDe, mudancasEm: fluxo.mudancasEm, defineMesmo })
  return { fluxo, valoresDe, textosDe }
}
