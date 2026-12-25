// Identidade de uma cópia do repositório e controle do que a subida dela iniciou.
// Só usa módulos do Node: roda num clone limpo, antes do npm ci.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as esperar } from 'node:timers/promises'
import { portaPreferida } from './portas.mjs'

export const RAIZ = fs.realpathSync(path.resolve(import.meta.dirname, '../..'))
// O caminho identifica a cópia. O nome da pasta sozinho não serve: dois clones podem se chamar "balcao".
export const hashDaCopia = (raiz) => crypto.createHash('sha256').update(raiz).digest('hex').slice(0, 8)
const HASH = hashDaCopia(RAIZ)
const NOME = path.basename(RAIZ).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24)

export const PROJETO = ['balcao', NOME, HASH].filter(Boolean).join('-')
export const PORTA_PREFERIDA = portaPreferida(HASH)
export const ESTADO = path.join(RAIZ, '.balcao')
export const LOGS = path.join(ESTADO, 'logs')
export const DADOS = path.join(RAIZ, 'dados')
export const ANEXOS = path.join(DADOS, 'anexos')

// Vai no fim da linha de comando de cada processo. É por ela, e nunca pela porta, que a derrubada acha o que é desta cópia,
// mesmo que alguém tenha apagado a pasta .balcao com os processos no ar.
export const MARCA = `copia-balcao-${HASH}`

export class ErroDeAmbiente extends Error {}

export function executar(comando, args, opcoes = {}) {
  const r = spawnSync(comando, args, { cwd: RAIZ, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opcoes })
  return { ok: r.status === 0, saida: `${r.stdout ?? ''}`.trim(), erro: `${r.stderr ?? ''}`.trim() || (r.error ? String(r.error) : '') }
}

export const compose = (...args) => ['compose', '-p', PROJETO, '-f', path.join(RAIZ, 'docker-compose.yml'), ...args]

/** Grupos de processos vivos que esta cópia iniciou. */
function gruposVivos() {
  // Um -o por coluna: no macOS, "pid=,pgid=" viraria um cabeçalho só.
  const { ok, saida, erro } = executar('ps', ['axww', '-o', 'pid=', '-o', 'pgid=', '-o', 'stat=', '-o', 'args='])
  if (!ok) throw new ErroDeAmbiente(`Não foi possível listar os processos: ${erro}`)
  const linhas = saida.split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)).filter((l) => l && !l[3].startsWith('Z'))
  const meus = new Set(linhas.filter((l) => l[4].split(/\s+/).includes(MARCA)).map((l) => Number(l[2])))
  return meus
}

/** Encerra API, worker e front desta cópia. Devolve quantos grupos de processos estavam no ar. */
export async function encerrarProcessos() {
  const inicial = gruposVivos()
  const sinalizar = (grupos, sinal) => {
    for (const grupo of grupos) {
      try {
        process.kill(-grupo, sinal)
      } catch (erro) {
        if (erro.code !== 'ESRCH') throw erro
      }
    }
  }
  sinalizar(inicial, 'SIGTERM')
  for (let i = 0; i < 50 && gruposVivos().size > 0; i++) await esperar(100)
  sinalizar(gruposVivos(), 'SIGKILL')
  for (let i = 0; i < 20 && gruposVivos().size > 0; i++) await esperar(100)
  if (gruposVivos().size > 0) throw new ErroDeAmbiente('Há processo desta cópia que não encerrou')
  return inicial.size
}

export function exigirNode() {
  const [maior, menor] = process.versions.node.split('.').map(Number)
  if (maior < 22 || (maior === 22 && menor < 13)) throw new ErroDeAmbiente(`O Balcão precisa do Node.js 22.13 ou superior, e este é o ${process.version}.`)
}

export function exigirDocker() {
  if (process.platform === 'win32') throw new ErroDeAmbiente('No Windows, rode dentro do WSL.')
  if (!executar('docker', ['compose', 'version']).ok) throw new ErroDeAmbiente('Não achei o "docker compose". Instale o Docker e tente de novo.')
  const info = executar('docker', ['info', '--format', '{{.ServerVersion}}'])
  if (!info.ok) throw new ErroDeAmbiente(`O Docker não responde. Ele está no ar?\n${info.erro}`)
}

/** Roda o programa e transforma erro esperado em mensagem curta, sem pilha. */
export async function principal(fn) {
  try {
    await fn()
  } catch (erro) {
    console.error(erro instanceof ErroDeAmbiente ? `\nERRO: ${erro.message}` : erro)
    process.exitCode = 1
  }
}
