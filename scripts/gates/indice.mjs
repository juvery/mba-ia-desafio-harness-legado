// Uma passada pelo projeto, que anota o que a declaração de cada coisa não diz: onde ela é citada e o que lhe é atribuído.
// Nada é calculado aqui. Quem precisa do valor de uma anotação pergunta a valores.mjs.
import ts from 'typescript'
import { donoDoThis, ehAcesso, ehAmbiente, ehEscrita, ehIncremento, ehUso, limpar, parteDe, percorrer, topoDe } from './sintaxe.mjs'

const K = ts.SyntaxKind
// Escritas que entregam o lado direito como ele é. As outras, como `+=`, fazem uma conta com ele.
const ENTREGAM = [K.EqualsToken, K.AmpersandAmpersandEqualsToken, K.QuestionQuestionEqualsToken, K.BarBarEqualsToken]
export const OBJETO_GLOBAL = ['globalThis', 'global', 'window', 'self']
const SEMPRE_GLOBAIS = ['process', 'require', 'module', ...OBJETO_GLOBAL]
// Nomes que chegam a uma classe, a um protótipo ou a um protocolo da linguagem por fora do caminho comum.
const POUCO_USADOS = /^(?:constructor|prototype|hasInstance)$/

export function guardar(mapa, chave, item) {
  if (!mapa.has(chave)) mapa.set(chave, [])
  mapa.get(chave).push(item)
}

/** Nome escrito no código, `x.nome` ou `x['nome']`. */
export const nomeDoAcesso = (no) => (ts.isPropertyAccessExpression(no) ? no.name.text : ts.isElementAccessExpression(no) && ts.isStringLiteralLike(no.argumentExpression) ? no.argumentExpression.text : undefined)

/** A expressão que vem depois de `extends`. */
const superiorDe = (classe) => classe?.heritageClauses?.find((h) => h.token === K.ExtendsKeyword)?.types[0]?.expression

export function indexar(tipos, fontes) {
  function simboloDe(no) {
    if (ts.isShorthandPropertyAssignment(no.parent) && no.parent.name === no) return tipos.getShorthandAssignmentValueSymbol(no.parent)
    return tipos.getSymbolAtLocation(ts.isPropertyAccessExpression(no) ? no.name : no)
  }
  /** Segue os imports e os exports até onde dá para ver: o nome que vem de fora do projeto para no último deles. */
  function seguirAlias(simbolo) {
    // `export default a.b` entrega o valor de a.b, e não o nome b.
    const ehValor = (d) => ts.isExportAssignment(d) && !ts.isIdentifier(d.expression)
    while (simbolo && simbolo.flags & ts.SymbolFlags.Alias && !simbolo.declarations?.some(ehValor)) {
      const proximo = tipos.getImmediateAliasedSymbol(simbolo)
      if (!proximo?.declarations?.length) return simbolo
      simbolo = proximo
    }
    return simbolo
  }
  const declaracaoDoSimbolo = (simbolo) => {
    const alvo = seguirAlias(simbolo)
    return alvo?.valueDeclaration ?? alvo?.declarations?.[0]
  }
  const declaracaoDe = (no) => declaracaoDoSimbolo(simboloDe(no))
  /** Das declarações do mesmo nome, como duas assinaturas ou dois `var a`, a que guarda as anotações daqui. */
  const principal = (d) => (d.name && ts.isIdentifier(d.name) && declaracaoDe(d.name)) || d

  const referencias = new Map() // declaração: cada lugar em que ela é usada como valor
  const soltos = new Map() // nome que o projeto não declara: cada lugar em que aparece
  const escritas = new Map() // variável: a origem de cada coisa que lhe é atribuída
  const origens = new Map() // cada `o.nome`, `o[k]` e `...resto` que recebe algo: a origem do que é posto ali
  const setters = [] // cada `set nome(x)`
  const thisDe = new Map() // função ou campo: cada `this` e `super` que são dele
  const derivadas = new Map() // classe: as que a estendem
  const doSuper = new Map() // classe: cada super(…) que chama o construtor dela
  const comArguments = new Set() // funções que usam `arguments`
  const acessos = new Map() // nome da propriedade: cada lugar que a lê ou troca. `undefined`: nome calculado
  const lidosSemChamar = new Set() // os nomes lidos sem chamar: um método assim pode receber outro `this`
  const citados = new Set() // os nomes pouco usados que aparecem no projeto
  const carregamentos = [] // cada import() do projeto
  const metas = [] // cada import.meta
  const namespaces = []
  const exportadores = new Map() // declaração: cada arquivo ou namespace que a exporta, e com que nome

  /** Nome que o projeto não declara. Os do Node só deixam de ser globais no arquivo que declara outra coisa com o nome deles. */
  function ehSolto(no) {
    const declaracoes = (simboloDe(no)?.declarations ?? []).filter((d) => !ehAmbiente(d))
    return SEMPRE_GLOBAIS.includes(no.text) ? declaracoes.every((d) => d.getSourceFile() !== no.getSourceFile()) : declaracoes.length === 0
  }

  /**
   * A origem diz de onde vem o que é atribuído: `{ de }`, uma expressão; `{ itemDe }`, os itens de uma lista; `{ de, parte }`,
   * a parte de outra origem que uma desestruturação lê; `{ apaga }`, um delete; `{}`, não se sabe.
   */
  function escrever(bruto, origem) {
    const alvo = limpar(bruto)
    if (ts.isIdentifier(alvo)) guardar(escritas, declaracaoDe(alvo), origem)
    else if (ehAcesso(alvo)) origens.set(alvo, origem)
    else {
      for (const no of alvo.properties ?? alvo.elements ?? []) {
        if (ts.isOmittedExpression(no)) continue
        origens.set(no, origem)
        escrever(parteDe(no).destino, { de: origem, parte: no })
      }
    }
  }

  function anotar(no) {
    if (ehEscrita(no)) escrever(no.left, ENTREGAM.includes(no.operatorToken.kind) ? { de: no.right } : {})
    else if (ehIncremento(no)) escrever(no.operand, {})
    else if (ts.isDeleteExpression(no)) escrever(no.expression, { apaga: true })
    else if ((ts.isForOfStatement(no) || ts.isForInStatement(no)) && !ts.isVariableDeclarationList(no.initializer)) escrever(no.initializer, ts.isForOfStatement(no) ? { itemDe: no.expression } : {})
    else if (ts.isCallExpression(no) && no.expression.kind === K.ImportKeyword) carregamentos.push(no)
    else if (ts.isCallExpression(no) && no.expression.getText() === 'Reflect.get') lidosSemChamar.add(undefined)
    else if (ts.isCallExpression(no) && no.expression.kind === K.SuperKeyword) guardar(doSuper, baseDe(ts.findAncestor(no, ts.isClassLike)), no)
    else if (ts.isMetaProperty(no) && no.keywordToken === K.ImportKeyword) metas.push(no)
    else if (no.kind === K.ThisKeyword || (no.kind === K.SuperKeyword && ehAcesso(no.parent))) guardar(thisDe, donoDoThis(no), no)
    else if (ts.isSetAccessor(no)) setters.push(no)
    else if (ts.isModuleDeclaration(no)) namespaces.push(no)
    else if (ts.isClassLike(no)) guardar(derivadas, baseDe(no), no)
    else if (ts.isIdentifier(no) && ehUso(no)) {
      if (no.text === 'arguments') comArguments.add(ts.findAncestor(no, (f) => ts.isFunctionLike(f) && !ts.isArrowFunction(f)))
      if (ehSolto(no)) guardar(soltos, no.text, no)
      else guardar(referencias, declaracaoDe(no), no)
    }
    if (POUCO_USADOS.test(no.text)) citados.add(no.text)
    const ehParte = ts.isBindingElement(no) || ts.isPropertyAssignment(no) || ts.isShorthandPropertyAssignment(no)
    if (!ehAcesso(no) && !ehParte) return
    const nome = ehParte ? (no.propertyName ?? no.name).text : nomeDoAcesso(no)
    guardar(acessos, nome, no)
    const chamado = ehAcesso(no) && ts.isCallExpression(topoDe(no).parent) && topoDe(no).parent.expression === topoDe(no)
    if (!chamado) lidosSemChamar.add(nome)
  }

  /** A classe do projeto que esta estende. `undefined`: nenhuma, ou uma que não dá para ver. */
  function baseDe(classe) {
    const superior = superiorDe(classe)
    const d = superior && (ts.isIdentifier(limpar(superior)) || ehAcesso(limpar(superior))) ? declaracaoDe(limpar(superior)) : undefined
    const inicial = d && ts.isVariableDeclaration(d) && d.initializer ? limpar(d.initializer) : d
    return inicial && ts.isClassLike(inicial) ? inicial : undefined
  }

  for (const fonte of fontes) percorrer(fonte, anotar)
  // Alguma função com `this` pode ser posta em outro objeto: não é de uma classe, ou é um método lido sem chamar.
  const thisPodeSerOutro = [...thisDe.keys()].some((no) => !ts.isSourceFile(no) && (!ts.isClassLike(no.parent) || (ts.isMethodDeclaration(no) && lidosSemChamar.has(no.name.text))))
  for (const dono of [...fontes, ...namespaces]) {
    const simbolo = tipos.getSymbolAtLocation(dono.name ?? dono)
    for (const s of simbolo ? tipos.getExportsOfModule(simbolo) : []) guardar(exportadores, declaracaoDoSimbolo(s), { dono: declaracaoDoSimbolo(simbolo), simbolo, nome: s.name })
  }
  return { simboloDe, seguirAlias, declaracaoDe, principal, ehSolto, baseDe, referencias, soltos, escritas, origens, setters, thisDe, thisPodeSerOutro, derivadas, doSuper, comArguments, acessos, lidosSemChamar, citados, carregamentos, metas, exportadores }
}
