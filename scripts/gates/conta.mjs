// Faz cada conta uma vez só, mesmo quando uma depende da outra em círculo. Uma conta devolve uma lista de valores.
// A que passa de um dos limites devolve também `naoSei`: nunca trava, e nunca finge que terminou.

export const LIMITE_DE_VALORES = 500
const LIMITE_DO_CAMINHO = 60
const LIMITE_DE_PASSOS = 5000
const LIMITE_DAS_TENTATIVAS = 50_000 // passos somados de uma consulta, que é refeita enquanto avança
const VOLTAS_LIVRES = 100 // de quantas voltas um círculo dispõe antes de a lista só poder crescer

/** `vigiar` é chamada a cada conta nova, e pode interromper todas com um erro. */
export function criarConta(naoSei, vigiar = () => {}) {
  function semRepetir(valores, limite) {
    const unicos = [...new Set(valores)]
    return unicos.length > limite ? [...new Set([...unicos.slice(0, limite), naoSei])] : unicos
  }

  // As que dependem umas das outras em círculo (`a = b`, `b = a`) são refeitas juntas, a partir da primeira em que se
  // entrou, até nenhuma achar valor novo. É o algoritmo de Tarjan, com repetição.
  const prontas = new Map()
  const desistidas = new Map() // as que nem com novas tentativas terminaram
  let consulta

  /** O resultado da conta `chave`. `calcular` só é chamada se ela ainda não foi feita, e pode pedir outras contas. */
  function conta(chave, calcular, limite = LIMITE_DE_VALORES) {
    if (prontas.has(chave)) return prontas.get(chave)
    vigiar()
    if (!consulta) return desistidas.get(chave) ?? consultar({ chave, calcular, limite })
    const { valores, abertas, vistas, pilha } = consulta
    // `alcance` é a altura da conta aberta mais antiga de que a atual depende; -1 é o que o limite cortou.
    const depender = (altura, lista) => {
      consulta.alcance = Math.min(consulta.alcance, altura)
      return lista
    }
    if (abertas.has(chave)) return depender(abertas.get(chave), valores.get(chave) ?? [])
    if (vistas.has(chave)) return depender(vistas.get(chave), valores.get(chave))
    if (abertas.size >= LIMITE_DO_CAMINHO) consulta.corte ??= { chave, calcular, limite }
    if (abertas.size >= LIMITE_DO_CAMINHO || ++consulta.passos > LIMITE_DE_PASSOS) return depender(-1, [naoSei])

    const altura = abertas.size
    const base = pilha.length
    const alcanceDeFora = consulta.alcance
    abertas.set(chave, altura)
    let mudancas
    do {
      for (const doCirculo of pilha.splice(base)) vistas.delete(doCirculo)
      mudancas = consulta.mudancas
      consulta.alcance = Infinity
      const antes = valores.get(chave) ?? []
      // Na primeira volta falta o que as outras ainda vão achar, e uma conta pode responder `naoSei` cedo demais. Por isso
      // cada volta refaz a lista. Se elas nunca concordam, a lista passa a só crescer, e termina.
      const agora = semRepetir(consulta.voltas < VOLTAS_LIVRES ? calcular() : [...antes, ...calcular()], limite)
      valores.set(chave, agora)
      if (agora.length !== antes.length || new Set([...antes, ...agora]).size > antes.length) consulta.mudancas++
    } while (consulta.alcance === altura && consulta.mudancas > mudancas && ++consulta.voltas)
    abertas.delete(chave)
    pilha.push(chave)
    if (consulta.alcance >= altura) {
      // Não depende de nenhuma conta aberta antes dela: o círculo fechou.
      for (const doCirculo of pilha.splice(base)) {
        vistas.delete(doCirculo)
        prontas.set(doCirculo, valores.get(doCirculo))
      }
      consulta.alcance = alcanceDeFora
    } else {
      vistas.set(chave, consulta.alcance)
      consulta.alcance = Math.min(consulta.alcance, alcanceDeFora)
    }
    return valores.get(chave)
  }

  function consultar(primeira) {
    const { chave } = primeira
    // Se o caminho é fundo demais, a conta em que ele foi cortado é feita à parte, e depois se volta à que precisava dela.
    const pedidas = [primeira]
    let passos = 0
    let parcial = []
    while (pedidas.length > 0) {
      const pedida = pedidas.at(-1)
      const prontasAntes = prontas.size
      const { valores } = (consulta = { valores: new Map(), abertas: new Map(), vistas: new Map(), pilha: [], passos: 0, voltas: 0, mudancas: 0, alcance: Infinity, corte: undefined })
      conta(pedida.chave, pedida.calcular, pedida.limite)
      const { corte } = consulta
      passos += consulta.passos
      consulta = undefined
      if (prontas.has(pedida.chave)) {
        pedidas.pop()
        continue
      }
      if (pedida.chave === chave) parcial = valores.get(chave)
      if (passos > LIMITE_DAS_TENTATIVAS) break
      if (corte && !pedidas.some((p) => p.chave === corte.chave)) pedidas.push(corte)
      else if (prontas.size === prontasAntes) break
    }
    if (!prontas.has(chave)) desistidas.set(chave, [...new Set([naoSei, ...parcial])])
    return prontas.get(chave) ?? desistidas.get(chave)
  }

  return conta
}
