// O que dá para dizer de um nó só olhando a árvore, sem saber o que os nomes valem.
import ts from 'typescript'

const K = ts.SyntaxKind

export const ehAcesso = (no) => ts.isPropertyAccessExpression(no) || ts.isElementAccessExpression(no)
const ehAtribuicao = (no) => ts.isBinaryExpression(no) && no.operatorToken.kind === K.EqualsToken
/** Qualquer escrita com operador: `=`, `??=`, `+=`… */
export const ehEscrita = (no) => ts.isBinaryExpression(no) && no.operatorToken.kind >= K.FirstAssignment && no.operatorToken.kind <= K.LastAssignment
export const ehIncremento = (no) => (ts.isPrefixUnaryExpression(no) || ts.isPostfixUnaryExpression(no)) && [K.PlusPlusToken, K.MinusMinusToken].includes(no.operator)

/** Tira o que não muda o valor: parênteses, asserções de tipo e await. */
export function limpar(no) {
  while (ts.isParenthesizedExpression(no) || ts.isAsExpression(no) || ts.isTypeAssertionExpression(no) || ts.isNonNullExpression(no) || ts.isSatisfiesExpression(no) || ts.isAwaitExpression(no)) no = no.expression
  return no
}

/** Passa por todos os nós, de fora para dentro. Sem recursão: uma soma de milhares de textos estouraria a pilha. */
export function percorrer(raiz, visitar) {
  const pilha = [raiz]
  while (pilha.length > 0) {
    const no = pilha.pop()
    visitar(no)
    const filhos = []
    ts.forEachChild(no, (filho) => {
      filhos.push(filho)
    })
    pilha.push(...filhos.reverse())
  }
}

/** O maior nó com o mesmo valor: a expressão com os parênteses, as asserções e o await em volta. Quem a usa é o pai dele. */
export function topoDe(no) {
  while (limpar(no.parent) !== no.parent) no = no.parent
  return no
}

/** `x as 'zod'` em volta da expressão. `as const` não conta: não afirma nada que o código já não diga. */
export function temAssercao(no) {
  for (; limpar(no) !== no; no = no.expression) if ((ts.isAsExpression(no) || ts.isTypeAssertionExpression(no)) && !ts.isConstTypeReference(no.type)) return true
  return false
}

/** Há um await em volta da expressão. Um objeto com `then` vira outra coisa nele. */
export function temAwait(no) {
  for (; limpar(no) !== no; no = no.expression) if (ts.isAwaitExpression(no)) return true
  return false
}

/** A declaração só dá um tipo ao que nasce em outro lugar: está num .d.ts ou dentro de um `declare`. */
export const ehAmbiente = (d) => d.getSourceFile().isDeclarationFile || Boolean(ts.findAncestor(d, (no) => ts.canHaveModifiers(no) && ts.getModifiers(no)?.some((m) => m.kind === K.DeclareKeyword)))

/** O nome aparece como valor ou é chamado, e não para ser declarado, importado, exportado de novo ou citado num tipo. */
export function ehUso(no) {
  const pai = no.parent
  if (ts.isShorthandPropertyAssignment(pai)) return true
  if (ts.isQualifiedName(pai)) return false // só aparece em tipos, como em `typeof process.env`
  return pai.name !== no && pai.propertyName !== no && pai.label !== no && !ts.isExportSpecifier(pai) && !ts.isTypeQueryNode(pai) && !ts.isPartOfTypeNode(no)
}

/** A função ou o campo que dá o `this` daquele ponto. A seta usa o de fora. */
export function donoDoThis(no) {
  const temThis = (n) => (ts.isFunctionLike(n) && !ts.isArrowFunction(n)) || ts.isPropertyDeclaration(n) || ts.isClassStaticBlockDeclaration(n) || ts.isSourceFile(n)
  while (!temThis(no)) no = no.parent
  return no
}

/**
 * Uma parte de `{ a, b: c = 1, ...resto }` ou `[a, , b]`: de que propriedade ela lê (`nome` ou `indice`), o valor padrão e,
 * na atribuição, o destino. Na declaração, o destino é o próprio nó.
 */
export function parteDe(no) {
  const emLista = ts.isArrayBindingPattern(no.parent) || ts.isArrayLiteralExpression(no.parent)
  const parte = {
    resto: Boolean(no.dotDotDotToken) || ts.isSpreadElement(no) || ts.isSpreadAssignment(no),
    nome: emLista ? undefined : (no.propertyName ?? no.name),
    indice: emLista ? String(no.parent.elements.indexOf(no)) : undefined,
  }
  if (ts.isBindingElement(no)) return { ...parte, padrao: no.initializer }
  if (parte.resto) return { ...parte, destino: no.expression }
  if (ts.isShorthandPropertyAssignment(no)) return { ...parte, destino: no.name, padrao: no.objectAssignmentInitializer }
  const destino = ts.isPropertyAssignment(no) ? no.initializer : no
  return ehAtribuicao(destino) ? { ...parte, destino: destino.left, padrao: destino.right } : { ...parte, destino }
}

/** O objeto ou a lista está recebendo valores, `({ a, b: [c] } = x)`, e não sendo criado. */
export function ehPadrao(no) {
  const topo = topoDe(no)
  const pai = topo.parent
  if (ehAtribuicao(pai) || ts.isForOfStatement(pai) || ts.isForInStatement(pai)) return (pai.left ?? pai.initializer) === topo
  if (ts.isPropertyAssignment(pai) || ts.isSpreadAssignment(pai) || ts.isSpreadElement(pai)) return ehPadrao(pai.parent)
  return ts.isArrayLiteralExpression(pai) && ehPadrao(pai)
}

/** O `b = 1` de `({ a: b = 1 } = x)` ou de `[b = 1] = x`: é o valor padrão da parte, e não outra atribuição. */
export const ehValorPadrao = (no) => ehAtribuicao(no) && ((ts.isPropertyAssignment(no.parent) && ehPadrao(no.parent.parent)) || (ts.isArrayLiteralExpression(no.parent) && ehPadrao(no.parent)))

/** A função em que o `return` está. */
export const funcaoDo = (no) => ts.findAncestor(no, ts.isFunctionLike)

/** As expressões que a função devolve, sem entrar nas funções de dentro dela. `return` sozinho entra como undefined. */
export function retornosDe(funcao) {
  if (!ts.isBlock(funcao.body)) return [funcao.body]
  const achados = funcao.flags & ts.NodeFlags.HasImplicitReturn ? [undefined] : []
  const visitar = (no) => {
    if (ts.isFunctionLike(no) || ts.isClassLike(no)) return
    if (ts.isReturnStatement(no)) achados.push(no.expression)
    ts.forEachChild(no, visitar)
  }
  ts.forEachChild(funcao.body, visitar)
  return achados
}
