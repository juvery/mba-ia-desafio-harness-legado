// Rastro para a frente: a partir de uma expressão, acha o que o projeto faz com o valor dela, uso por uso.
// Só segue os usos que conhece. Qualquer outro é uma fuga: dali em diante não dá para saber o que acontece com o valor.
// O que é guardado num objeto, numa lista, numa classe ou num arquivo continua em cada lugar que lê aquela propriedade dele.
//
// Usos, com o nó em que acontecem:
//   chamada     chama a função
//   presa       f.bind(x), que é a própria f com o `this` decidido
//   entregue    dá a função a then, map ou outro método que a chama
//   leitura     lê uma propriedade: x.a, { a } = x, Reflect.get(x, 'a')
//   escrita     põe algo numa propriedade
//   mexida      muda a lista por um método dela, como push
//   mistura     Object.assign põe coisas nele
//   metodo      chama um método da linguagem, que pode levar o que há dentro
//   percorrida  for...of e `...x`
//   copia       passa tudo para outro objeto: { ...x }
//   derivada    cria uma lista com o que há nele: Object.values, Array.from…
//   lido        lê tudo o que há dentro: JSON.stringify
//   citado      recebe o valor e o nome da propriedade: spyOn(x, 'a')
//   fuga        não se sabe
import ts from 'typescript'
import { nomeDoAcesso, OBJETO_GLOBAL } from './indice.mjs'
import { ehAcesso, ehPadrao, funcaoDo, limpar, parteDe, topoDe } from './sintaxe.mjs'
import { ehChamadaPelaLinguagem, ehClasse, ehConhecido, ehDoProtocolo, ehDuvida, ehFuncao, ehLista, GLOBAL, INDEFINIDO, OUTRO, valor } from './valor.mjs'

const K = ts.SyntaxKind
const LIMITE_DE_USOS = 5000

// Onde o valor pode estar, quando não se sabe a propriedade exata.
const ITEM = '*' // alguma posição da lista
const ALGUMA = '?' // alguma propriedade do objeto

// Usam o valor ali mesmo, sem levá-lo adiante: `if (x)`, `typeof x`, `!x`…
const NAO_LEVAM = new Set([K.ExpressionStatement, K.IfStatement, K.WhileStatement, K.DoStatement, K.ForStatement, K.ForInStatement, K.SwitchStatement, K.CaseClause, K.TypeOfExpression, K.VoidExpression, K.DeleteExpression, K.PrefixUnaryExpression, K.PostfixUnaryExpression, K.ComputedPropertyName])
export const naoLeva = (no) => NAO_LEVAM.has(topoDe(no).parent.kind)
const ATRIBUEM = new Set([K.EqualsToken, K.QuestionQuestionEqualsToken, K.BarBarEqualsToken, K.AmpersandAmpersandEqualsToken])
const VALEM_O_ESQUERDO = new Set([K.QuestionQuestionToken, K.BarBarToken, K.QuestionQuestionEqualsToken, K.BarBarEqualsToken])
const VALEM_O_DIREITO = new Set([...VALEM_O_ESQUERDO, ...ATRIBUEM, K.AmpersandAmpersandToken, K.CommaToken])

// Métodos de lista, pelo que fazem com os itens.
const PASSA_CADA_ITEM = /^(?:map|forEach|flatMap|filter|find|findLast|findIndex|findLastIndex|some|every)$/
const COMPARA_ITENS = /^(?:sort|toSorted)$/
const ACUMULA = /^reduce(?:Right)?$/ // entrega o item no segundo parâmetro e o que a função devolveu no primeiro
const DEVOLVE_UM_ITEM = /^(?:at|pop|shift|find|findLast)$/
export const DEVOLVE_LISTA_COM_ELES = /^(?:filter|slice|splice|concat|toSorted|toReversed|toSpliced|with|values)$/
export const DEVOLVE_A_MESMA = /^(?:sort|reverse|fill|copyWithin)$/
const GUARDA_NA_LISTA = /^(?:push|unshift|fill|splice)$/
const MEXE_NA_LISTA = /^(?:push|unshift|fill|splice|sort|reverse|copyWithin|shift|pop)$/
const SO_CONSULTA = /^(?:includes|indexOf|lastIndexOf|join|keys)$/
const DE_LISTA = [PASSA_CADA_ITEM, COMPARA_ITENS, ACUMULA, DEVOLVE_UM_ITEM, DEVOLVE_LISTA_COM_ELES, DEVOLVE_A_MESMA, GUARDA_NA_LISTA, SO_CONSULTA]

// Métodos que todo objeto tem e não levam nada, e os que devolvem o próprio objeto, como process.on(…).
const DE_TODO_OBJETO = /^(?:hasOwnProperty|isPrototypeOf|propertyIsEnumerable|toString|toLocaleString)$/
const DEVOLVE_O_DONO = /^(?:valueOf|on|once|off|addListener|prependListener|prependOnceListener|removeListener|removeAllListeners|setMaxListeners)$/
const DA_PROMESSA = /^(?:then|catch|finally)$/

// Funções da linguagem, pelo que fazem com o argumento.
const NADA_SAI = /^(?:Object\.(?:keys|hasOwn|isFrozen|is)|Array\.isArray|String|Boolean|Number)$/
const SO_LE = /^(?:console\.\w+|JSON\.stringify|structuredClone)$/
const CRIA_LISTA = /^(?:Object\.(?:values|entries)|Array\.from|Promise\.all)$/
export const DEVOLVE_O_ARGUMENTO = /^(?:Object\.(?:freeze|seal)|Promise\.resolve)$/
// Recebem o valor e, ao lado, o nome da propriedade ou do evento de que precisam: spyOn(process, 'exit').
const DIZ_DE_QUE_PRECISA = /^(?:(?:.*\.)?(?:spyOn|spy|stub|replace|method|on|once)|(?:Object|Reflect)\.\w+)$/s

const INDIRETA = /^(?:call|apply|bind)$/
const ehPosicao = (chave) => chave === ITEM || /^\d+$/.test(chave ?? '')
const casa = (chave, lida) => lida === undefined || chave === ALGUMA || (chave === ITEM ? ehPosicao(lida) : chave === lida)
const conheceOMetodo = (metodo) => DE_TODO_OBJETO.test(metodo) || DE_LISTA.some((metodos) => metodos.test(metodo))

/** Uma parte de `[a, o.b] = x`, que lê x pela posição. */
const ehParteDeLista = (no) => ts.isArrayBindingPattern(no.parent) || (ts.isArrayLiteralExpression(no.parent) && ehPadrao(no.parent))
/** x.a e Reflect.get(x, 'a') valem o que leram. As partes de `{ a } = x` põem isso em outro lugar. */
const ehLeituraDireta = (no) => (ehAcesso(no) || ts.isCallExpression(no)) && !ehParteDeLista(no)

export const ehEstatico = (d) => ts.isClassStaticBlockDeclaration(d) || (ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Static) !== 0
export const construtorDe = (classe) => classe.members.find((m) => ts.isConstructorDeclaration(m) && m.body)
/** O decorador recebe o que decora e pode trocá-lo. */
export const temDecorador = (d) => ts.canHaveDecorators(d) && Boolean(ts.getDecorators(d)?.length)

export function criarFluxo({ indice, conta, par, valoresDe, chavesDe, propriedade, ehPrivada, donoDe, chavesDoAcesso, chavesDoNome, chavesDaParte, nomeGlobal, ehNumero, vemDeFora, carregamDe, sobra, defineMesmo, retornos, daOrigem }) {
  // ---- Um passo ----

  /** Para onde vai, dali, o valor da expressão: os próximos lugares e os usos que terminam ali. */
  const passo = (no) => colher((r) => daExpressao(r, no))
  function colher(seguir) {
    const r = { segue: [], usos: [], guardados: new Set(), pendentes: [] }
    seguir(r)
    while (r.pendentes.length > 0) guardado(r, ...r.pendentes.pop())
    return r
  }
  const ir = (r, no) => r.segue.push(no)
  const usar = (r, uso, no) => r.usos.push(valor(uso, no))

  function daExpressao(r, no) {
    // Dentro dos métodos do objeto, ele é o `this`.
    if (ts.isObjectLiteralExpression(no)) {
      for (const p of no.properties) irAoThis(r, funcaoDaParte(p))
      if (no.properties.some(trazFuncaoDeFora)) usar(r, 'fuga', no)
    }
    const topo = topoDe(no)
    const pai = topo.parent
    if (naoLeva(no)) return undefined
    if (ts.isVariableDeclaration(pai)) return receber(r, pai)
    if (ts.isParameter(pai) || ts.isBindingElement(pai)) return sobra(pai) ? undefined : receber(r, pai)
    if (ts.isPropertyDeclaration(pai)) return membro(r, pai)
    if (ts.isEnumMember(pai)) return guardar(r, donoDe(pai.parent), pai.name.text, pai)
    if (ts.isShorthandPropertyAssignment(pai) && pai.objectAssignmentInitializer === topo) return sobra(pai) ? undefined : destino(r, pai.name)
    if (ts.isPropertyAssignment(pai) || ts.isShorthandPropertyAssignment(pai)) return ehPadrao(pai.parent) ? undefined : naPropriedade(r, pai)
    if (ts.isArrayLiteralExpression(pai)) {
      const antes = pai.elements.slice(0, pai.elements.indexOf(topo))
      return ehPadrao(pai) ? undefined : guardar(r, valor('no', pai), antes.some(ts.isSpreadElement) ? ITEM : posicaoEm(valor('no', pai), antes.length), pai)
    }
    if (ts.isSpreadAssignment(pai) || ts.isSpreadElement(pai)) return ehPadrao(pai.parent) ? undefined : usar(r, ts.isSpreadElement(pai) ? 'percorrida' : 'copia', pai)
    if (ts.isConditionalExpression(pai)) return pai.condition === topo ? undefined : ir(r, pai)
    if (ts.isBinaryExpression(pai)) {
      const operador = pai.operatorToken.kind
      if (operador === K.InstanceOfKeyword && indice.citados.has('hasInstance')) return usar(r, 'fuga', pai)
      if (pai.right === topo && sobra(pai)) return undefined
      if (pai.right === topo && ATRIBUEM.has(operador)) destino(r, pai.left)
      return (pai.right === topo ? VALEM_O_DIREITO : VALEM_O_ESQUERDO).has(operador) ? ir(r, pai) : undefined
    }
    if (ehAcesso(pai)) return pai.expression === topo ? noAcesso(r, pai) : undefined
    if (ts.isCallExpression(pai) || ts.isNewExpression(pai)) return pai.expression === topo ? usar(r, 'chamada', pai) : naPosicao(r, topo, 0)
    if (ts.isReturnStatement(pai) || ts.isArrowFunction(pai)) return devolvido(r, funcaoDo(pai), topo)
    if (ts.isExportAssignment(pai) && !pai.isExportEquals) return variavel(r, pai)
    if (ts.isForOfStatement(pai)) return pai.expression === topo ? usar(r, 'percorrida', pai) : undefined
    // Num texto entre crases o valor vira texto, a não ser que uma função o receba.
    if (ts.isTemplateSpan(pai) && !ts.isTaggedTemplateExpression(pai.parent.parent)) return undefined
    if (ts.isExpressionWithTypeArguments(pai)) {
      const classe = ts.findAncestor(pai, ts.isClassLike)
      return indice.baseDe(classe) && !indice.baseEmDuvida(classe) ? undefined : usar(r, 'fuga', pai)
    }
    return usar(r, 'fuga', pai)
  }

  const funcaoDaParte = (p) => (p.initializer ? limpar(p.initializer) : p)
  /**
   * A parte dá ao objeto uma função que a linguagem chama, que não está escrita ali e que usa o `this`: um toString dado pelo
   * nome, devolvido por um getter, copiado de outro objeto ou herdado por __proto__. Ela lê e muda o que quiser do objeto.
   */
  function trazFuncaoDeFora(p) {
    if (ts.isSpreadAssignment(p)) return copiaFuncao(p.expression)
    if (!p.name || ts.isObjectBindingPattern(p.name) || ts.isArrayBindingPattern(p.name)) return false
    if (p.name.text === '__proto__' && ts.isPropertyAssignment(p)) return limpar(p.initializer).kind !== K.NullKeyword
    return (ts.isGetAccessor(p) || !ts.isFunctionLike(funcaoDaParte(p))) && daFuncaoALinguagem(p)
  }
  /** Copiar o objeto leva uma função assim, dele ou de outro que ele copiou. */
  const copiaFuncao = (no) => conta(par(no, copiaFuncao), () => valoresDe(no).filter((v) => v.no && ts.isObjectLiteralExpression(v.no))
    .map((v) => v.no.properties.some((p) => (ts.isSpreadAssignment(p) ? copiaFuncao(p.expression) : daFuncaoALinguagem(p))))).includes(true)
  const daFuncaoALinguagem = (p) => usaOThis(chavesDoNome(p.name), () => {
    if (ts.isGetAccessor(p)) return retornos(p)
    return ts.isParameter(p) || ts.isShorthandPropertyAssignment(p) ? valoresDe(p.name) : ts.isFunctionLike(p) ? [valor('no', p)] : p.initializer ? valoresDe(p.initializer) : []
  })
  /** Com um destes nomes a linguagem chama a função, e ela usa o `this`. O nome que não se conhece pode ser um deles. */
  const usaOThis = (chaves, valores) => chaves.some((chave) => chave === undefined || ehChamadaPelaLinguagem(chave)) && valores().some(temThis)
  const temThis = (v) => ehFuncao(v) && indice.thisDe.has(v.no)

  function irAoThis(r, funcao) {
    for (const este of indice.thisDe.get(funcao) ?? []) ir(r, este)
  }

  function noAcesso(r, acesso) {
    const { parent: usa } = topoDe(acesso)
    const chamada = ts.isCallExpression(usa) && limpar(usa.expression) === acesso ? usa : undefined
    const lidas = chavesDoAcesso(acesso)
    const escrito = indice.origens.has(acesso)
    if (escrito) usar(r, 'escrita', acesso)
    if (ts.isTaggedTemplateExpression(usa) && valoresDe(acesso).some(temThis)) usar(r, 'fuga', acesso)
    // Com `x.then = f`, o `await x` dá o que f entregar.
    if (escrito && (lidas.includes('then') || usaOThis(lidas, () => daOrigem(indice.origens.get(acesso))))) usar(r, 'fuga', acesso)
    // `x.a ??= b` escreve e lê.
    if (!escrito || (ts.isBinaryExpression(usa) && usa.operatorToken.kind !== K.EqualsToken)) usar(r, 'leitura', acesso)
    // o.__proto__ e globalThis.globalThis levam ao mesmo lugar.
    if (lidas.includes('__proto__') || (lidas.some((lida) => OBJETO_GLOBAL.includes(lida)) && valoresDe(acesso).includes(GLOBAL))) ir(r, acesso)
    if (chamada) noMetodo(r, acesso, chamada, lidas.length === 1 ? lidas[0] : undefined)
    else if (INDIRETA.test(lidas[0])) usar(r, 'fuga', acesso)
  }

  /** `x.metodo(…)`: o que o método faz com x. O que ele faz com o que há dentro de x é com peloMetodo. */
  function noMetodo(r, acesso, chamada, metodo) {
    const donos = valoresDe(acesso.expression)
    const metodos = donos.filter(ehConhecido).flatMap((dono) => {
      const achados = propriedade(dono, metodo)
      for (const { no } of achados.filter(ehFuncao)) if (!jaEDele(no, dono)) irAoThis(r, no)
      return achados
    })
    if (metodos.some(ehFuncao) && !metodos.some(ehDuvida) && !donos.some(ehDuvida)) return undefined
    // lista[i](x) chama um item, e não um método.
    if (/^\d+$/.test(metodo) || (ts.isElementAccessExpression(acesso) && ehNumero(acesso.argumentExpression))) return undefined
    usar(r, 'metodo', chamada)
    const [primeiro] = chamada.arguments
    if (INDIRETA.test(metodo)) {
      if (metodo !== 'bind' || chamada.arguments.length > 1) return usar(r, 'fuga', acesso)
      usar(r, 'presa', chamada)
      return ir(r, chamada)
    }
    if (metodo === 'then') {
      // Sem uma função, a promessa segue como está.
      if (!primeiro || !valoresDe(primeiro).every(ehFuncao)) ir(r, chamada)
      return paraCada(r, chamada, primeiro, (funcao) => parametro(r, funcao, 0, chamada))
    }
    if (DA_PROMESSA.test(metodo) || DEVOLVE_O_DONO.test(metodo) || DEVOLVE_A_MESMA.test(metodo)) ir(r, chamada)
    if (PASSA_CADA_ITEM.test(metodo) || ACUMULA.test(metodo)) paraCada(r, chamada, primeiro, (funcao) => parametro(r, funcao, ACUMULA.test(metodo) ? 3 : 2, chamada))
    if (MEXE_NA_LISTA.test(metodo)) return usar(r, 'mexida', chamada)
    // o.__defineGetter__ muda o objeto. Um método de fora, como process.exit(), não leva o dono a lugar nenhum.
    return /^__/.test(metodo) || (!conheceOMetodo(metodo) && donos.some(ehLista)) ? usar(r, 'fuga', chamada) : undefined
  }

  /** O `this` do método de uma classe já é seguido nos objetos dela. Num objeto que o tomou emprestado, não. */
  const jaEDele = (funcao, dono) => ts.isClassLike(funcao.parent) && Boolean(dono.instancia || dono.membros) && parentes(funcao.parent).includes((dono.instancia ?? dono.membros).valueDeclaration)

  /** Chama `seguir` com cada função que o argumento pode valer. Se ele pode ser outra coisa, o valor escapa. */
  function paraCada(r, chamada, argumentoDela, seguir) {
    const alvos = argumentoDela ? valoresDe(argumentoDela).filter((v) => v !== INDEFINIDO && v !== OUTRO) : []
    for (const v of alvos) {
      if (ehFuncao(v)) seguir(v.no)
      else usar(r, 'fuga', chamada)
    }
  }

  // ---- O que está guardado ----

  /** Põe o valor numa propriedade do dono. */
  function guardar(r, dono, chave, lugar) {
    if (dono === INDEFINIDO || dono === OUTRO || dono.texto !== undefined || r.guardados.has(par(dono, chave))) return
    r.guardados.add(par(dono, chave))
    r.pendentes.push([dono, chave, lugar])
  }

  /** O que está numa propriedade do dono segue por onde ela for lida. */
  function guardado(r, dono, chave, lugar) {
    if (ehDoProtocolo(chave)) usar(r, 'fuga', lugar)
    if (!ehConhecido(dono) && (dono !== GLOBAL || chave === ALGUMA)) return usar(r, 'fuga', lugar)
    // Do que está no __proto__ de um objeto se lê como se fosse dele.
    if (chave === '__proto__') return lugaresDe(r, dono)
    // globalThis.nome também se escreve só `nome`.
    if (dono === GLOBAL) for (const no of indice.soltos.get(chave) ?? []) ir(r, no)
    return usosDoDono(dono, DE_CONTEUDO).forEach((uso) => peloUso(r, uso, dono, chave, lugar))
  }

  /** Para onde um uso do dono leva o que está na propriedade dele. */
  function peloUso(r, uso, dono, chave, lugar) {
    const { leitura, copia, percorrida, metodo, derivada, lido, citado, fuga } = uso
    if (leitura) return pelaLeitura(r, leitura, chave)
    if (copia) return pelaCopia(r, copia, chave)
    if (percorrida) return pelaVolta(r, percorrida, chave)
    if (metodo) return peloMetodo(r, metodo, dono, chave)
    if (lido) return usar(r, 'lido', lido)
    if (citado) return chavesCitadas(citado).some((citada) => citada === undefined || citada === chave) ? usar(r, 'fuga', citado) : undefined
    if (derivada) {
      const nome = nomeGlobal(derivada.expression)
      if (nome === 'Object.entries') return guardar(r, valor('entrada', derivada), '1', derivada)
      if (nome !== 'Object.values' && !ehPosicao(chave)) return usar(r, 'fuga', derivada)
      return guardar(r, valor('no', derivada), nome === 'Promise.all' ? chave : ITEM, derivada)
    }
    // Uma biblioteca que recebe o objeto não lê um campo private dele.
    return fuga && ehPrivada(dono, chave) ? undefined : usar(r, 'fuga', fuga ?? lugar)
  }

  function pelaLeitura(r, no, chave) {
    // `[a] = x` percorre x. O que não é lista só se percorre com um iterador próprio.
    if (ehParteDeLista(no) && !ehPosicao(chave)) return usar(r, 'fuga', no)
    return chavesDaLeitura(no).some((lida) => casa(chave, lida)) ? daLeitura(r, no) : undefined
  }

  function pelaCopia(r, no, chave) {
    if (ts.isCallExpression(no)) {
      aosSetters(r, chave, no)
      return valoresDe(no.arguments[0]).forEach((dono) => guardar(r, dono, chave, no))
    }
    if (ts.isSpreadAssignment(no) && !ehPadrao(no.parent)) return redefinida(no, chave) ? undefined : guardar(r, valor('no', no.parent), chave, no)
    if (parteDe(no).indice) return ehPosicao(chave) ? guardar(r, valor('resto', no), ITEM, no) : usar(r, 'fuga', no)
    // Em `{ a, ...resto }`, o que sai em `a` não está em `resto`.
    const saiu = [...(no.parent.elements ?? no.parent.properties)].some((parte) => parte !== no && chavesDaParte(parteDe(parte)).every((lida) => lida === chave))
    return saiu ? undefined : guardar(r, valor('resto', no), chave, no)
  }

  function pelaVolta(r, no, chave) {
    if (!ehPosicao(chave)) return usar(r, 'fuga', no)
    if (ts.isForOfStatement(no)) return ts.isVariableDeclarationList(no.initializer) ? receber(r, no.initializer.declarations[0]) : destino(r, no.initializer)
    if (ts.isArrayLiteralExpression(no.parent)) return guardar(r, valor('no', no.parent), ITEM, no)
    if (chave !== ITEM) return naPosicao(r, no, Number(chave))
    // Sem saber a posição na lista, o item pode cair em qualquer parâmetro.
    const aceitos = valoresDe(no.parent.expression).map((v) => (ehFuncao(v) ? v.no : ehClasse(v) ? construtorDe(v.membros.valueDeclaration) : undefined)?.parameters.length ?? 1)
    for (let i = 0; i < Math.max(1, ...aceitos); i++) naPosicao(r, no, i)
    return undefined
  }

  function peloMetodo(r, chamada, dono, chave) {
    const metodo = nomeDoAcesso(limpar(chamada.expression))
    const proprios = propriedade(dono, metodo)
    const visita = par(par(dono, chave), chamada)
    if (r.guardados.has(visita)) return undefined
    r.guardados.add(visita)
    // Num método do próprio dono, o que está guardado se lê pelo `this`.
    for (const { no } of proprios.filter(ehFuncao)) {
      for (const este of jaEDele(no, dono) ? [] : (indice.thisDe.get(no) ?? [])) usosDe(este, DE_CONTEUDO).forEach((uso) => peloUso(r, uso, dono, chave, chamada))
    }
    if (proprios.some(ehFuncao) && !proprios.some(ehDuvida)) return undefined
    // Nestes, quem segue é o dono inteiro.
    if (DA_PROMESSA.test(metodo) || DEVOLVE_O_DONO.test(metodo) || DE_TODO_OBJETO.test(metodo)) return undefined
    // Uma função que não se conhece só lê o que está ao lado dela, pelo `this`, se for do projeto.
    if (!ehPosicao(chave)) return indice.thisPodeSerOutro && proprios.some(ehDuvida) && !casa(chave, metodo) ? usar(r, 'fuga', chamada) : undefined
    const [primeiro] = chamada.arguments
    // Sem valor inicial, reduce começa pelo primeiro item, e o devolve se ele for o único.
    const comecaPorUm = ACUMULA.test(metodo) && chamada.arguments.length < 2
    const parametros = PASSA_CADA_ITEM.test(metodo) ? [0] : COMPARA_ITENS.test(metodo) || comecaPorUm ? [0, 1] : ACUMULA.test(metodo) ? [1] : []
    if (parametros.length > 0) paraCada(r, chamada, primeiro, (funcao) => parametros.forEach((i) => parametro(r, funcao, i, chamada)))
    if (DEVOLVE_UM_ITEM.test(metodo) || comecaPorUm) return ir(r, chamada)
    if (DEVOLVE_LISTA_COM_ELES.test(metodo)) return guardar(r, valor('no', chamada), ITEM, chamada)
    return conheceOMetodo(metodo) ? undefined : usar(r, 'fuga', chamada)
  }

  // ---- Argumentos ----

  /** `f(no)`, ou o item `i` de `f(...no)`. Depois de um `...x` não se sabe em que parâmetro ele cai. */
  function naPosicao(r, no, i) {
    const { parent: chamada } = no
    const posicao = chamada.arguments.indexOf(no)
    return chamada.arguments.slice(0, posicao).some(ts.isSpreadElement) ? usar(r, 'fuga', chamada) : argumento(r, chamada, posicao + i)
  }

  function argumento(r, chamada, i) {
    const alvo = limpar(chamada.expression)
    if (alvo.kind === K.ImportKeyword) return undefined
    if (alvo.kind === K.SuperKeyword) return construtor(r, indice.baseDe(ts.findAncestor(chamada, ts.isClassLike)), i, chamada)
    const alvos = valoresDe(alvo).filter((v) => v !== INDEFINIDO && v !== OUTRO)
    if (alvos.every((v) => ehFuncao(v) || (ehClasse(v) && ts.isNewExpression(chamada)))) {
      return alvos.forEach((v) => (v.no ? parametro(r, v.no, i, chamada) : construtor(r, v.membros.valueDeclaration, i, chamada)))
    }
    if (ehAcesso(alvo)) {
      const metodo = nomeDoAcesso(alvo)
      // f.call(x, a) e f.bind(x, a) dão a f o `this` x e o primeiro argumento a.
      const funcoes = metodo === 'call' || metodo === 'bind' ? valoresDe(alvo.expression) : []
      if (funcoes.length > 0 && funcoes.every(ehFuncao)) return funcoes.forEach(({ no }) => (i === 0 ? irAoThis(r, no) : parametro(r, no, i - 1, chamada)))
      if (i === 0 && INDIRETA.test(metodo) && ehDoProprio(limpar(alvo.expression), chamada.arguments[0])) {
        if (!DEVOLVE_O_DONO.test(nomeDoAcesso(limpar(alvo.expression)))) return undefined
        return metodo === 'bind' ? usosDe(chamada, DE_CHAMADA).forEach((uso) => uso.chamada && ir(r, uso.chamada)) : ir(r, chamada)
      }
      if (aoMetodo(r, chamada, alvo, metodo, i)) return undefined
    }
    return aFuncaoDaLinguagem(r, chamada, nomeGlobal(alvo) ?? '', i)
  }

  /** process.on.bind(process) dá ao método o próprio dono, que não é do projeto. */
  const ehDoProprio = (metodo, dono) => ehAcesso(metodo) && metodo.expression.getText() === dono.getText() && valoresDe(dono).every((v) => ehDuvida(v) || v === GLOBAL)

  /** O valor dado a um método de lista ou de promessa. Devolve false quando não se conhece o método. */
  function aoMetodo(r, chamada, alvo, metodo, i) {
    const listas = valoresDe(alvo.expression)
    const daLista = listas.length > 0 && listas.every(ehLista)
    if (daLista && SO_CONSULTA.test(metodo)) return true
    if (daLista && GUARDA_NA_LISTA.test(metodo)) {
      for (const lista of listas) guardar(r, lista, ITEM, chamada)
      return true
    }
    if (i > 0 || !(metodo === 'then' || (daLista && metodo !== 'flatMap' && (PASSA_CADA_ITEM.test(metodo) || ACUMULA.test(metodo))))) return false
    usar(r, 'entregue', chamada)
    return true
  }

  function aFuncaoDaLinguagem(r, chamada, nome, i) {
    if (NADA_SAI.test(nome)) return undefined
    if (nome === 'Reflect.get' && i === 0 && chamada.arguments.length === 2) return usar(r, 'leitura', chamada)
    if (nome === 'Object.assign' && i > 0) return usar(r, 'copia', chamada)
    if (nome === 'Object.assign') {
      usar(r, chamada.arguments.slice(1).some(copiaFuncao) ? 'fuga' : 'mistura', chamada)
      return ir(r, chamada)
    }
    // O segundo argumento de Array.from e JSON.stringify pode ser uma função, que recebe o que há no primeiro.
    const semFuncao = !chamada.arguments.slice(1).some((a) => valoresDe(a).some((v) => ehFuncao(v) || ehDuvida(v)))
    if (nome.startsWith('console.') || (i === 0 && semFuncao)) {
      if (DEVOLVE_O_ARGUMENTO.test(nome)) return ir(r, chamada)
      if (SO_LE.test(nome)) return usar(r, 'lido', chamada)
      if (CRIA_LISTA.test(nome)) return usar(r, 'derivada', chamada)
    }
    const proximo = chamada.arguments[i + 1]
    const dizQual = proximo && DIZ_DE_QUE_PRECISA.test(chamada.expression.getText()) && vemDeFora(chamada.expression) && chavesDe(proximo).every((texto) => texto !== undefined)
    if (!dizQual) return usar(r, 'fuga', chamada)
    if (nome === 'Object.defineProperty') ir(r, chamada)
    if (/^(?:Object|Reflect)\./.test(nome) && chavesDe(proximo).some(ehChamadaPelaLinguagem)) usar(r, 'fuga', chamada)
    return usar(r, 'citado', chamada.arguments[i])
  }

  function parametro(r, funcao, i, chamada) {
    const parametros = funcao.parameters.filter((p) => p.name.getText() !== 'this')
    const ultimo = parametros.at(-1)
    if (indice.comArguments.has(funcao)) usar(r, 'fuga', chamada)
    if (ultimo?.dotDotDotToken && i >= parametros.length - 1) guardar(r, valor('resto', ultimo), posicaoEm(valor('resto', ultimo), i - parametros.length + 1), chamada)
    else if (parametros[i]) receber(r, parametros[i])
  }

  function construtor(r, classe, i, chamada) {
    if (!classe) usar(r, 'fuga', chamada)
    else if (construtorDe(classe)) parametro(r, construtorDe(classe), i, chamada)
    else if (classe.heritageClauses?.some((h) => h.token === K.ExtendsKeyword)) construtor(r, indice.baseDe(classe), i, chamada)
  }

  // ---- Quem recebe ----

  /** Uma variável, um parâmetro ou uma parte de desestruturação recebe o valor. */
  function receber(r, d) {
    if (!ts.isIdentifier(d.name)) return padrao(r, d.name)
    variavel(r, d)
    return ts.isParameter(d) && ts.isParameterPropertyDeclaration(d, d.parent) ? membro(r, d) : undefined
  }

  /** Cada lugar que usa o nome. Quem tem o arquivo ou o namespace inteiro na mão também chega a ele. */
  function variavel(r, declaracao) {
    const d = indice.principal(declaracao)
    for (const no of [...(indice.referencias.get(d) ?? []), ...carregamDe(d)]) ir(r, no)
    for (const { simbolo, nome } of indice.exportadores.get(d) ?? []) guardar(r, valor('membros', simbolo), nome, d)
  }

  function padrao(r, alvo) {
    for (const no of alvo.elements ?? alvo.properties ?? []) if (!ts.isOmittedExpression(no)) usar(r, parteDe(no).resto ? 'copia' : 'leitura', no)
  }
  const naParte = (r, no) => (ts.isBindingElement(no) || ts.isParameter(no) ? receber(r, no) : destino(r, parteDe(no).destino))

  /** O lado esquerdo de uma atribuição recebe o valor. */
  function destino(r, bruto) {
    const alvo = limpar(bruto)
    if (ts.isIdentifier(alvo)) return indice.ehSolto(alvo) ? guardar(r, GLOBAL, alvo.text, alvo) : variavel(r, indice.declaracaoDe(alvo))
    if (!ehAcesso(alvo)) return padrao(r, alvo)
    for (const chave of chavesDoAcesso(alvo)) {
      aosSetters(r, chave, alvo)
      for (const dono of valoresDe(alvo.expression)) guardar(r, dono, chave ?? (ehLista(dono) ? ITEM : ALGUMA), alvo)
    }
    return undefined
  }

  /** Um `set chave(x)` recebe o que se põe na propriedade. */
  function aosSetters(r, chave, lugar) {
    for (const setter of indice.setters) if (chave === undefined || chavesDoNome(setter.name).some((nome) => nome === undefined || casa(chave, nome))) parametro(r, setter, 0, lugar)
  }

  // ---- Objetos, classes e funções ----

  /** Outra definição da mesma propriedade, depois desta e no mesmo objeto, fica no lugar dela. */
  function redefinida(parte, chave) {
    const depois = parte.parent.properties.slice(parte.parent.properties.indexOf(parte) + 1)
    // `__proto__: x` põe o protótipo, e não uma propriedade: nada depois a troca.
    return chave !== undefined && chave !== '__proto__' && depois.some((p) => defineMesmo(p, chave))
  }

  function naPropriedade(r, parte) {
    for (const nome of chavesDoNome(parte.name)) if (!redefinida(parte, nome)) guardar(r, valor('no', parte.parent), nome ?? ALGUMA, parte)
  }

  /** Um campo, um método ou um parâmetro que vira campo guarda o valor. */
  function membro(r, d) {
    const classe = ts.isParameter(d) ? d.parent.parent : d.parent
    if (temDecorador(d) && !ts.isParameter(d)) usar(r, 'fuga', d)
    for (const nome of chavesDoNome(d.name)) guardar(r, donoDe(classe, !ehEstatico(d)), nome ?? ALGUMA, d)
  }

  const descendentes = (classe) => (indice.derivadas.get(classe) ?? []).flatMap((d) => [d, ...descendentes(d)])
  function ascendentes(classe) {
    const achados = []
    for (let base = indice.baseDe(classe); base && !achados.includes(base); base = indice.baseDe(base)) achados.push(base)
    return achados
  }
  /** A classe, as que ela estende e as que a estendem: um objeto de qualquer uma pode passar pelo código das outras. */
  const parentes = (classe) => [classe, ...ascendentes(classe), ...descendentes(classe)]

  /** Todos os lugares em que o objeto, a lista, a classe ou o arquivo aparece. */
  function lugaresDe(r, dono) {
    if (dono.no) return ir(r, dono.no)
    if (dono.resto) return naParte(r, dono.resto)
    if (dono.entrada) return guardar(r, valor('no', dono.entrada), ITEM, dono.entrada)
    if (dono === GLOBAL) return OBJETO_GLOBAL.forEach((nome) => (indice.soltos.get(nome) ?? []).forEach((no) => ir(r, no)))
    if (dono.instancia) return objetosDe(r, dono.instancia.valueDeclaration)
    const d = dono.membros.valueDeclaration
    if (ts.isClassLike(d)) return aClasseEAsDerivadas(r, d)
    // Num arquivo .js, `module` e `exports` são outra coisa.
    return ts.isSourceFile(d) || ts.isModuleDeclaration(d) || ts.isEnumDeclaration(d) || ts.isFunctionDeclaration(d) ? variavel(r, d) : usar(r, 'fuga', d)
  }

  /** Em `campo = function () {}`, a função tem um `this` só dela. */
  const thisDoMembro = (r, m) => new Set([m, ...(ts.isPropertyDeclaration(m) ? [funcaoDaParte(m)] : [])]).forEach((funcao) => irAoThis(r, funcao))
  /** Os campos e getters da classe, com os parâmetros do construtor que viram campo. */
  const partesDe = (classe) => [...classe.members.filter((m) => ts.isPropertyDeclaration(m) || ts.isGetAccessor(m)), ...(construtorDe(classe)?.parameters.filter((p) => ts.isParameterPropertyDeclaration(p, p.parent)) ?? [])]

  function aClasse(r, classe) {
    if (temDecorador(classe)) usar(r, 'fuga', classe)
    if (ts.isClassExpression(classe)) ir(r, classe)
    variavel(r, classe)
    for (const c of parentes(classe)) for (const m of c.members) if (ehEstatico(m)) thisDoMembro(r, m)
    if (partesDe(classe).some((m) => ehEstatico(m) && trazFuncaoDeFora(m))) usar(r, 'fuga', classe)
    if (indice.citados.has('constructor')) guardar(r, donoDe(classe, true), 'constructor', classe)
  }

  /** O que está numa classe também se lê pelas que a estendem. */
  const aClasseEAsDerivadas = (r, classe) => [classe, ...descendentes(classe)].forEach((c) => aClasse(r, c))

  /** Cada expressão que vale um objeto da classe: os `new` e os `this`. */
  function objetosDe(r, classe) {
    for (const c of parentes(classe)) {
      for (const m of c.members) if (!ehEstatico(m)) thisDoMembro(r, m)
      if (partesDe(c).some((m) => !ehEstatico(m) && trazFuncaoDeFora(m))) usar(r, 'fuga', c)
      for (const { chamada } of usosDaClasse(c)) {
        if (chamada && ts.isNewExpression(chamada)) ir(r, chamada)
        else if (!chamada) usar(r, 'fuga', classe)
      }
    }
    if (indice.citados.has('prototype')) for (const c of parentes(classe)) guardar(r, donoDe(c), 'prototype', c)
  }

  function daFuncao(r, funcao) {
    if (ts.isMethodDeclaration(funcao)) return noObjeto(r, funcao)
    if (!ts.isFunctionDeclaration(funcao)) ir(r, funcao)
    return variavel(r, funcao)
  }
  const noObjeto = (r, d) => (ts.isClassLike(d.parent) ? membro(r, d) : naPropriedade(r, d))

  /** O que a função devolve chega a cada chamada dela. O construtor que devolve um objeto troca o que o `new` cria. */
  function devolvido(r, funcao, lugar) {
    if (!funcao || funcao.asteriskToken) return usar(r, 'fuga', lugar)
    if (ts.isGetAccessor(funcao)) return noObjeto(r, funcao)
    if (ts.isSetAccessor(funcao)) return undefined
    for (const { chamada, entregue, presa } of usosDaFuncao(funcao)) {
      const metodo = entregue && nomeDoAcesso(limpar(entregue.expression))
      if (chamada && chamada.expression.kind !== K.SuperKeyword) ir(r, chamada)
      else if (metodo === 'then') ir(r, entregue)
      else if (metodo === 'map') guardar(r, valor('no', entregue), ITEM, entregue)
      else if (ACUMULA.test(metodo)) {
        ir(r, entregue)
        parametro(r, funcao, 0, entregue)
      } else if (!entregue && !presa) usar(r, 'fuga', lugar)
    }
    return undefined
  }

  // ---- Perguntas ----

  /** Os usos dos tipos pedidos, até onde o valor for. */
  const usosDe = (no, quais) => conta(par(no, quais), () => ateOFim(passo(no), quais), LIMITE_DE_USOS)
  const ateOFim = ({ segue, usos }, quais) => [...usos.filter((uso) => quais.test(Object.keys(uso)[0])), ...segue.flatMap((no) => usosDe(no, quais))]
  const aPartirDe = (chave, quais, seguir) => conta(par(chave, quais), () => ateOFim(colher(seguir), quais), LIMITE_DE_USOS)

  const DE_CHAMADA = /^(?:chamada|presa|entregue|citado|fuga)$/
  const DE_MUDANCA = /^(?:escrita|mexida|mistura|citado|fuga)$/
  const DE_CONTEUDO = /^(?:leitura|copia|percorrida|metodo|derivada|lido|citado|fuga)$/

  const usosDoDono = (dono, quais) => (dono.no ? usosDe(dono.no, quais) : aPartirDe(dono, quais, (r) => lugaresDe(r, dono)))
  // A declaração de uma classe ou de uma função tem outra conta: a da expressão, quando ela é uma, só segue aquele lugar.
  const usosDaClasse = (classe) => aPartirDe(par(classe, 'declaração'), DE_CHAMADA, (r) => aClasse(r, classe))

  /** Cada lugar em que a função é chamada, ou de onde ela escapa e pode ser chamada sem que se veja. */
  function usosDaFuncao(funcao) {
    if (!ts.isConstructorDeclaration(funcao)) return aPartirDe(par(funcao, 'declaração'), DE_CHAMADA, (r) => daFuncao(r, funcao))
    const criacoes = (classe) => [
      ...usosDaClasse(classe),
      ...(indice.doSuper.get(classe) ?? []).map((chamada) => valor('chamada', chamada)),
      ...(indice.derivadas.get(classe) ?? []).filter((d) => !construtorDe(d)).flatMap(criacoes),
    ]
    return criacoes(funcao.parent)
  }

  /** Os usos em que o `this` da função ainda está por decidir: depois de um f.bind(x), ele já é x. */
  function usosSemThis(funcao) {
    const usos = usosDaFuncao(funcao)
    const comThis = new Set(usos.flatMap(({ presa }) => (presa ? usosDe(presa, DE_CHAMADA) : [])))
    return usos.filter((uso) => !comThis.has(uso))
  }

  /** O que muda um objeto, uma lista, um arquivo, a classe ou os objetos dela depois de criados. */
  function mudancasEm(dono) {
    const classe = ehClasse(dono) ? dono.membros.valueDeclaration : undefined
    // O que muda numa classe muda também nas que a estendem.
    return [dono, ...(classe ? ascendentes(classe).map((c) => donoDe(c)) : [])].flatMap((d) => usosDoDono(d, DE_MUDANCA))
  }

  /** A posição de um item na lista. Se um método a embaralha, ou se ela escapa, ele pode acabar em qualquer uma. */
  const posicaoEm = (lista, i) => (mudancasEm(lista).every((uso) => uso.escrita) ? String(i) : ITEM)

  /** Que propriedades uma leitura pode alcançar, e para onde vai o que ela devolve. */
  const chavesDaLeitura = (no) => (!ehLeituraDireta(no) ? chavesDaParte(parteDe(no)) : ehAcesso(no) ? chavesDoAcesso(no) : chavesDe(no.arguments[1]))
  const daLeitura = (r, no) => (ehLeituraDireta(no) ? ir(r, no) : naParte(r, no))
  /** Em spyOn(x, 'nome') ou _.get(x, 'nome.outro'), as propriedades de x que o argumento ao lado diz. */
  const chavesCitadas = (no) => chavesDe(no.parent.arguments[no.parent.arguments.indexOf(no) + 1]).map((texto) => texto?.split('.')[0])

  const depoisDaLeitura = (no) => colher((r) => daLeitura(r, no))
  /** Para onde vai o valor que está num nome, a classe com as que a estendem, ou o que a chamada põe no primeiro parâmetro da função. */
  const aPartirDoNome = (d) => colher((r) => variavel(r, d))
  const aPartirDaClasse = (classe) => colher((r) => aClasseEAsDerivadas(r, classe))
  const aPartirDoArgumento = (funcao, chamada) => colher((r) => parametro(r, funcao, 0, chamada))

  return { passo, usosDaFuncao, usosSemThis, mudancasEm, descendentes, chavesDaEscrita: chavesDoAcesso, chavesDaLeitura, chavesCitadas, depoisDaLeitura, aPartirDoNome, aPartirDaClasse, aPartirDoArgumento }
}

export const ehPrivado = (d) => Boolean(d.name && ts.isPrivateIdentifier(d.name)) || (ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Private) !== 0
