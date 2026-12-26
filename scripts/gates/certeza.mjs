// Diz quando é certo que um valor não falta. Um valor padrão, `a ?? b`, ou o que outro objeto troca, `{ ...a, ...b }`, conta
// sempre como possível. Só fica de fora se dá para ver no próprio código de onde vem tudo o que pode estar no lugar dele: um
// valor escrito, uma constante, um objeto ou uma lista que ninguém muda, ou o parâmetro de uma função que só é chamada ali.
// Campo de classe, retorno de função e parâmetro de função exportada nunca são certos: um pode ser lido antes de existir, e a
// outra, chamada por quem não se vê. A lista daqui é do que se prova. O que falta nela faz acusar a mais, e não a menos.
import ts from 'typescript'
import { ehAcesso, ehAmbiente, limpar, parteDe, temAwait, topoDe } from './sintaxe.mjs'
import { INDEFINIDO, OUTRO } from './valor.mjs'

const K = ts.SyntaxKind
const ehEscrito = (no) => ts.isStringLiteralLike(no) || ts.isNumericLiteral(no) || ts.isObjectLiteralExpression(no) || ts.isArrayLiteralExpression(no) || ts.isFunctionLike(no) || ts.isVoidExpression(no) || [K.NullKeyword, K.TrueKeyword, K.FalseKeyword].includes(no.kind)

export function criarCerteza({ indice, conta, par, valoresDe, chavesDoAcesso, chavesDoNome, chavesDaParte, posicaoDe, mudancasEm, defineMesmo }) {
  /** Dá para ver no código tudo o que a expressão pode valer. */
  const certo = (bruto) => !temAwait(bruto) && provar(par(limpar(bruto), certo), () => calcular(limpar(bruto)))
  /** Cada prova é feita uma vez só. Num círculo a resposta ainda não existe, e no limite da conta ela vem com a dúvida. */
  function provar(chave, prova) {
    const respostas = conta(chave, () => [prova()])
    return respostas.length === 1 && respostas[0] === true
  }

  function calcular(no) {
    if (ehEscrito(no)) return true
    if (ts.isConditionalExpression(no)) return certo(no.whenTrue) && certo(no.whenFalse)
    if (ts.isBinaryExpression(no)) return certo(no.left) && certo(no.right)
    if (ehAcesso(no)) return leituraCerta(no.expression, chavesDoAcesso(no))
    if (!ts.isIdentifier(no) || indice.ehSolto(no)) return no.text === 'undefined'
    const d = indice.declaracaoDe(no)
    if (!d || indice.escritas.has(d) || ehAmbiente(d)) return false
    if (ts.isFunctionDeclaration(d)) return true
    const padraoCerto = !d.initializer || certo(d.initializer)
    if (ts.isParameter(d)) return parametroCerto(d) && padraoCerto
    // let e const não se leem antes da hora; var, sim.
    if (!(ts.getCombinedNodeFlags(d) & ts.NodeFlags.BlockScoped)) return false
    return ts.isBindingElement(d) ? !d.dotDotDotToken && parteCerta(d) && padraoCerto : ts.isVariableDeclaration(d) && Boolean(d.initializer) && padraoCerto
  }

  /** `de.chave` só alcança objetos e listas escritos no código, que ninguém muda. */
  const leituraCerta = (de, chaves) => certo(de) && valoresDe(de).every((v) => v === INDEFINIDO || v === OUTRO || chaves.every((chave) => propriedadeCerta(v, chave)))
  const propriedadeCerta = (v, chave) => provar(par(par(v, propriedadeCerta), chave), () => calcularPropriedade(v, chave))
  function calcularPropriedade(v, chave) {
    const escrito = v.no && (ts.isObjectLiteralExpression(v.no) || ts.isArrayLiteralExpression(v.no))
    if (!escrito || chave === undefined || chave === '__proto__' || mudancasEm(v).length > 0) return false
    return ts.isArrayLiteralExpression(v.no) ? itemCerto(v.no.elements, chave) : definicaoCerta([...v.no.properties].reverse(), chave)
  }
  function itemCerto(itens, chave) {
    if (!/^\d+$/.test(chave) || itens.slice(0, Number(chave) + 1).some(ts.isSpreadElement)) return false
    const item = itens[chave]
    return !item || ts.isOmittedExpression(item) || certo(item)
  }
  /** De trás para a frente, até a parte que define a chave. Se nenhuma define, também é certo que ela falta. */
  function definicaoCerta(partes, chave) {
    for (const parte of partes) {
      if (ts.isSpreadAssignment(parte)) {
        if (!leituraCerta(parte.expression, [chave])) return false
        if (defineMesmo(parte, chave)) return true
        continue
      }
      const nomes = chavesDoNome(parte.name)
      if (nomes.length !== 1 || nomes[0] === undefined) return false
      if (nomes[0] !== chave) continue
      return ts.isMethodDeclaration(parte) || (ts.isPropertyAssignment(parte) && certo(parte.initializer)) || (ts.isShorthandPropertyAssignment(parte) && certo(parte.name))
    }
    // toString e constructor são herdados, e __proto__ traz o que não se vê aqui.
    return !(chave in {}) && !partes.some((p) => p.name?.text === '__proto__')
  }

  /** O que uma parte de `{ a, b: c = 1 } = x` lê de x. As que ficam dentro de outra parte não são certas. */
  function parteCerta(no) {
    const chaves = chavesDaParte(parteDe(no))
    if (!ts.isBindingElement(no)) {
      const origem = indice.origens.get(no)
      return Boolean(origem?.de?.kind) && !origem.parte && leituraCerta(origem.de, chaves)
    }
    const dono = no.parent.parent
    if (ts.isVariableDeclaration(dono)) return Boolean(dono.initializer) && leituraCerta(dono.initializer, chaves)
    return ts.isParameter(dono) && !dono.initializer && parametroCerto(dono) && recebidosPor(dono).every((argumento) => leituraCerta(argumento, chaves))
  }

  /** A função só é chamada ali, e cada chamada dá a este parâmetro um valor certo, ou nada. */
  const parametroCerto = (d) => !d.dotDotDotToken && chamadasDiretas(d.parent).length > 0 && recebidosPor(d).every(certo)
  const recebidosPor = (d) => chamadasDiretas(d.parent).flatMap((chamada) => chamada.arguments[posicaoDe(d)] ?? [])
  /** Cada chamada da função pelo nome. Nenhuma, se ela pode ser chamada de outro jeito: método, exportada, entregue ou guardada. */
  function chamadasDiretas(funcao) {
    const dono = ts.isFunctionDeclaration(funcao) ? funcao : topoDe(funcao).parent
    const temOutroNome = ts.isFunctionExpression(funcao) && funcao.name
    if (!(ts.isFunctionDeclaration(dono) || ts.isVariableDeclaration(dono)) || temOutroNome || indice.comArguments.has(funcao)) return []
    const d = indice.principal(dono)
    const usos = (indice.referencias.get(d) ?? []).map(topoDe)
    const soChama = (no) => ts.isCallExpression(no.parent) && no.parent.expression === no && !no.parent.arguments.some(ts.isSpreadElement)
    return indice.escritas.has(d) || indice.exportadores.has(d) || !usos.every(soChama) ? [] : usos.map((no) => no.parent)
  }

  return { certo, leituraCerta, parteCerta, parametroCerto }
}
