// Reserva do par de portas da API e do front, coordenada entre todas as cópias da máquina.
// Conferir que uma porta está livre não basta: até a API escutar nela, outra subida pode escolher a mesma.
import net from 'node:net'

export const HOST = '127.0.0.1'
const PRIMEIRA = 20000
const PARES = 5100
const PRIMEIRA_TRAVA = 14000

/** Par preferido de uma cópia, tirado do hash dela. */
export const portaPreferida = (hash) => PRIMEIRA + (parseInt(hash, 16) % 5000) * 2

const ehPar = (api) => Number.isInteger(api) && api % 2 === 0 && api >= PRIMEIRA && api < PRIMEIRA + PARES * 2

function escutar(porta) {
  return new Promise((resolve) => {
    const servidor = net.createServer((conexao) => conexao.destroy())
    servidor.on('error', () => resolve(undefined))
    servidor.listen({ port: porta, host: HOST, exclusive: true }, () => resolve(servidor))
  })
}

const fechar = (servidor) => new Promise((resolve) => servidor.close(resolve))

function alguemAtende(host, porta) {
  return new Promise((resolve) => {
    const conexao = net.connect({ host, port: porta, timeout: 500 })
    const fim = (resposta) => {
      conexao.destroy()
      resolve(resposta)
    }
    conexao.on('connect', () => fim(true)).on('error', () => fim(false)).on('timeout', () => fim(true))
  })
}

async function portaLivre(porta) {
  // A conexão pega quem escuta em todas as interfaces, que no macOS não impede um segundo bind em 127.0.0.1.
  if ((await alguemAtende('127.0.0.1', porta)) || (await alguemAtende('::1', porta))) return false
  const servidor = await escutar(porta)
  if (servidor) await fechar(servidor)
  return Boolean(servidor)
}

/**
 * Reserva o primeiro par livre: o salvo, o preferido e os seguintes, menos os de `evitar`.
 * A reserva é uma porta de trava, uma por par, que este processo escuta até chamar `liberar`. Só um processo da máquina
 * consegue escutar nela, e o sistema a solta quando ele termina, mesmo com kill -9: não sobra reserva órfã para limpar.
 */
export async function reservarPar({ salva, preferida, evitar = new Set() }) {
  const seguintes = Array.from({ length: 100 }, (_, i) => PRIMEIRA + ((preferida - PRIMEIRA) / 2 + i) % PARES * 2)
  for (const api of new Set([salva, ...seguintes])) {
    if (!ehPar(api) || evitar.has(api)) continue
    const trava = await escutar(PRIMEIRA_TRAVA + (api - PRIMEIRA) / 2)
    if (!trava) continue
    if ((await portaLivre(api)) && (await portaLivre(api + 1))) return { api, web: api + 1, liberar: () => fechar(trava) }
    await fechar(trava)
  }
  return undefined
}
