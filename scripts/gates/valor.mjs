// O que uma expressão pode valer. Cada valor tem um campo só, que diz o que ele é:
//   texto      um texto ou um número escrito no código
//   no         um objeto, uma lista ou uma função: o nó do código. A lista também pode ser a que uma chamada cria, como a.map(f)
//   resto      o que `...resto` recebe numa desestruturação ou num parâmetro: o nó dele
//   entrada    cada [chave, valor] que Object.entries dá: a chamada
//   membros    uma classe, um enum, um namespace ou um arquivo do projeto: o símbolo de onde saem as propriedades
//   instancia  o que `new` cria: o símbolo da classe
//   estado     uma das situações abaixo
// Os usos que fluxo.mjs acha também são valores, com o nome do uso no campo e o nó em que ele acontece.
// Valores iguais são o mesmo objeto: === compara, e um Set tira os repetidos.
import ts from 'typescript'

const criados = new Map()
export function valor(campo, conteudo) {
  if (!criados.has(campo)) criados.set(campo, new Map())
  const doCampo = criados.get(campo)
  if (!doCampo.has(conteudo)) doCampo.set(conteudo, { [campo]: conteudo })
  return doCampo.get(conteudo)
}

// Um símbolo só serve de chave. Guarda-se como texto, com uma marca que nenhum nome escrito no código tem.
const MARCA = '\u{F8FF}'
export const simbolo = (nome) => valor('texto', MARCA + nome)
export const ehTexto = (v) => v.texto !== undefined && !v.texto.startsWith(MARCA)

// Nomes de função que a linguagem chama por conta própria. Com o objeto no `this`: `${x}` chama x.toString, `x + 1`, x.valueOf,
// `await x`, x.then, e `for...of`, x[Symbol.iterator].
const PROTOCOLO = /^(?:then|next|toJSON)$/
const COMO_TEXTO = /^(?:toString|toLocaleString|valueOf)$/
/** O valor guardado aí pode ir parar na mão da linguagem. */
export const ehDoProtocolo = (chave) => PROTOCOLO.test(chave) || Boolean(chave?.startsWith(`${MARCA}Symbol.`))
export const ehChamadaPelaLinguagem = (chave) => ehDoProtocolo(chave) || COMO_TEXTO.test(chave)

export const DUVIDA = valor('estado', 'dúvida')
/** Dúvida que nem o tipo tira: um texto qualquer, ou o que Object.defineProperty troca sem o compilador ver. */
export const DUVIDA_FIRME = valor('estado', 'dúvida apesar do tipo')
/** O mesmo, depois de um `x as 'zod'`, que não prova nada. */
export const DUVIDA_DO_AS = valor('estado', 'dúvida coberta por um as')
export const INDEFINIDO = valor('estado', 'undefined')
export const AUSENTE = valor('estado', 'propriedade que falta')
export const OUTRO = valor('estado', 'null, true ou false')
export const GLOBAL = valor('estado', 'globalThis')

export const ehFirme = (v) => v === DUVIDA_FIRME || v === DUVIDA_DO_AS
export const ehDuvida = (v) => v === DUVIDA || ehFirme(v)
export const ehFuncao = (v) => Boolean(v.no) && ts.isFunctionLike(v.no)
export function ehLista(v) {
  if (v.resto) return !ts.isObjectBindingPattern(v.resto.parent) && !ts.isObjectLiteralExpression(v.resto.parent)
  return Boolean(v.entrada || (v.no && (ts.isArrayLiteralExpression(v.no) || ts.isCallExpression(v.no))))
}
// Num arquivo .js, uma função com `this.x = …` também tem símbolo de classe.
export const ehClasse = (v) => Boolean(v.membros?.valueDeclaration && ts.isClassLike(v.membros.valueDeclaration))
/** Um valor com propriedades que dá para ler: um objeto, uma lista, uma classe, um arquivo… */
export const ehConhecido = (v) => Boolean((v.no && !ehFuncao(v)) || v.resto || v.entrada || v.instancia || v.membros)
