// Sobe esta cópia do Balcão: Postgres, API, worker e front. Pode rodar de novo com tudo no ar.
//   node scripts/subir.mjs
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { setTimeout as esperar } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import { ANEXOS, compose, encerrarProcessos, ErroDeAmbiente, ESTADO, executar, exigirDocker, exigirNode, LOGS, MARCA, PORTA_INICIAL, principal, PROJETO, RAIZ } from './lib/copia.mjs'

const HOST = '127.0.0.1'
const naRaiz = (...partes) => path.join(RAIZ, ...partes)
const passo = (texto) => console.log(`- ${texto}`)

function fimDoLog(nome, linhas = 25) {
  return fs.readFileSync(path.join(LOGS, `${nome}.log`), 'utf8').trimEnd().split('\n').slice(-linhas).join('\n')
}

/** Roda um comando até o fim, com a saída num log, e só mostra a saída se ele falhar. */
function rodar(nome, comando, args, opcoes = {}) {
  const log = fs.openSync(path.join(LOGS, `${nome}.log`), 'w')
  return new Promise((resolve, reject) => {
    const falhou = (motivo) => reject(new ErroDeAmbiente(`${nome}: ${motivo}\n${fimDoLog(nome)}`))
    const processo = spawn(comando, args, { cwd: RAIZ, stdio: ['ignore', log, log], ...opcoes })
    processo.on('error', (erro) => falhou(erro.message))
    processo.on('close', (codigo) => (codigo === 0 ? resolve() : falhou(`saiu com código ${codigo}`)))
  }).finally(() => fs.closeSync(log))
}

const resumo = (...arquivos) => {
  const hash = crypto.createHash('sha256').update(`${process.version} ${process.platform} ${process.arch}`)
  for (const arquivo of arquivos) hash.update(fs.readFileSync(naRaiz(arquivo)))
  return hash.digest('hex')
}

/** Só refaz o trabalho quando os arquivos de que ele depende mudaram. */
async function seMudou(carimbo, valor, fazer) {
  const arquivo = naRaiz(carimbo)
  if (fs.existsSync(arquivo) && fs.readFileSync(arquivo, 'utf8') === valor) return
  await fazer()
  fs.writeFileSync(arquivo, valor)
}

async function instalar(pacote) {
  const nome = pacote === '.' ? 'raiz' : pacote
  // npm ci respeita o lockfile como está. --include=dev: a subida e os gates usam as dependências de desenvolvimento
  // mesmo com NODE_ENV=production no terminal.
  await seMudou(path.join(pacote, 'node_modules/.balcao-carimbo'), resumo(path.join(pacote, 'package-lock.json')), () =>
    rodar(`npm-${nome}`, 'npm', ['ci', '--include=dev', '--no-audit', '--no-fund'], { cwd: naRaiz(pacote) }),
  )
}

const PRISMA = naRaiz('api/node_modules/prisma/build/index.js')
const TSX = naRaiz('api/node_modules/tsx/dist/cli.mjs')
const VITE = naRaiz('web/node_modules/vite/bin/vite.js')

async function instalarApi() {
  await instalar('api')
  await seMudou('api/node_modules/.balcao-prisma', resumo('api/package-lock.json', 'api/prisma/schema.prisma'), () =>
    rodar('prisma-generate', process.execPath, [PRISMA, 'generate'], { cwd: naRaiz('api') }),
  )
}

async function subirBanco() {
  await rodar('postgres', 'docker', compose('up', '-d', '--wait'))
  const { ok, saida, erro } = executar('docker', compose('port', 'db', '5432'))
  const porta = Number(saida.split(':').at(-1))
  if (!ok || !porta) throw new ErroDeAmbiente(`O Docker não informou a porta do Postgres. ${erro}`)
  return porta
}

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
  return new Promise((resolve) => {
    const servidor = net.createServer()
    servidor.on('error', () => resolve(false)).listen(porta, HOST, () => servidor.close(() => resolve(true)))
  })
}

async function escolherPortas() {
  const arquivo = path.join(ESTADO, 'portas.json')
  const candidatas = []
  if (fs.existsSync(arquivo)) {
    const salvas = JSON.parse(fs.readFileSync(arquivo, 'utf8'))
    // Pasta copiada com cp leva o estado da original junto: as portas dela não valem aqui.
    if (salvas.raiz === RAIZ) candidatas.push(salvas.api)
  }
  for (let i = 0; i < 100; i++) candidatas.push(PORTA_INICIAL + i * 2)
  for (const api of candidatas) {
    if ((await portaLivre(api)) && (await portaLivre(api + 1))) {
      fs.writeFileSync(arquivo, JSON.stringify({ raiz: RAIZ, api, web: api + 1 }))
      return { api, web: api + 1 }
    }
  }
  throw new ErroDeAmbiente(`Não achei duas portas livres a partir da ${PORTA_INICIAL}`)
}

function gravarEnv(arquivo, comentario, valores) {
  const aspas = (v) => (/^[\w./:@-]*$/.test(v) ? v : v.includes("'") ? `"${v}"` : `'${v}'`)
  fs.writeFileSync(naRaiz(arquivo), `# ${comentario}\n${Object.entries(valores).map(([k, v]) => `${k}=${aspas(String(v))}\n`).join('')}`)
}

function configurar(portas, portaDoBanco) {
  const banco = `postgresql://balcao:balcao@${HOST}:${portaDoBanco}`
  const atual = fs.existsSync(naRaiz('api/.env')) ? parseEnv(fs.readFileSync(naRaiz('api/.env'), 'utf8')) : {}
  const api = {
    DATABASE_URL: `${banco}/balcao`,
    DATABASE_URL_TEST: `${banco}/balcao_test`,
    HOST,
    PORT: portas.api,
    WEB_ORIGIN: `http://localhost:${portas.web}`,
    UPLOAD_DIR: ANEXOS,
    JWT_SECRET: atual.JWT_SECRET || 'dev-secret',
    AI_MODE: atual.AI_MODE || 'fake',
    OPENAI_API_KEY: atual.OPENAI_API_KEY || '',
    TRIAGE_INTERVAL_MS: atual.TRIAGE_INTERVAL_MS || '2000',
  }
  const web = { VITE_API_URL: `http://localhost:${portas.api}`, WEB_HOST: HOST, WEB_PORT: portas.web }
  gravarEnv('api/.env', 'Gravado por scripts/subir.mjs. Mudança em AI_MODE, OPENAI_API_KEY, JWT_SECRET e TRIAGE_INTERVAL_MS é preservada.', api)
  gravarEnv('web/.env.local', 'Gravado por scripts/subir.mjs.', web)
  // Vão também no ambiente do processo: variável exportada no terminal ganha do arquivo .env e apontaria para outro lugar.
  const texto = (valores) => Object.fromEntries(Object.entries(valores).map(([k, v]) => [k, String(v)]))
  return { api: { ...process.env, ...texto(api) }, web: { ...process.env, ...texto(web) } }
}

function iniciar(nome, pasta, args, env) {
  const log = fs.openSync(path.join(LOGS, `${nome}.log`), 'w')
  const processo = spawn(process.execPath, args, { cwd: naRaiz(pasta), env, detached: true, stdio: ['ignore', log, log] })
  fs.closeSync(log)
  const servico = { nome, processo, saiu: false }
  processo.on('exit', () => (servico.saiu = true))
  processo.on('error', () => (servico.saiu = true))
  processo.unref()
  return servico
}

async function aguardar(servico, pronto, segundos = 60) {
  // performance.now(), e não Date.now(): no WSL o relógio de parede às vezes salta, e a espera acabaria antes ou depois da hora.
  const limite = performance.now() + segundos * 1000
  while (performance.now() < limite && !servico.saiu) {
    if (await pronto().catch(() => false)) return
    await esperar(200)
  }
  throw new ErroDeAmbiente(`${servico.nome} ${servico.saiu ? 'encerrou ao subir' : `não respondeu em ${segundos}s`}. Fim de .balcao/logs/${servico.nome}.log:\n${fimDoLog(servico.nome)}`)
}

function ativarHook() {
  const topo = executar('git', ['rev-parse', '--show-toplevel'])
  if (!topo.ok || fs.realpathSync(topo.saida) !== RAIZ) return 'não ativado: esta pasta não é a raiz de um repositório Git'
  // Caminho relativo: a configuração é dividida entre as worktrees, e cada uma usa o hook da sua própria pasta.
  const { ok, erro } = executar('git', ['config', '--local', 'core.hooksPath', '.githooks'])
  if (!ok) throw new ErroDeAmbiente(`Não foi possível ativar o hook: ${erro}`)
  return '.githooks/pre-commit, ativo'
}

await principal(async () => {
  exigirNode()
  exigirDocker()
  fs.mkdirSync(LOGS, { recursive: true })
  fs.mkdirSync(ANEXOS, { recursive: true })

  if ((await encerrarProcessos()) > 0) passo('processos da subida anterior desta cópia encerrados')
  passo('instalando dependências e subindo o Postgres')
  // allSettled: se um falhar, os outros terminam antes de a subida sair.
  const etapas = await Promise.allSettled([subirBanco(), instalar('.'), instalarApi(), instalar('web')])
  const falhas = etapas.filter((e) => e.status === 'rejected').map((e) => e.reason.message)
  if (falhas.length > 0) throw new ErroDeAmbiente(falhas.join('\n\n'))
  const portaDoBanco = etapas[0].value

  const portas = await escolherPortas()
  const env = configurar(portas, portaDoBanco)

  passo('aplicando migrations e seed')
  await rodar('migrations', process.execPath, [PRISMA, 'migrate', 'deploy'], { cwd: naRaiz('api'), env: env.api })
  await rodar('seed', process.execPath, [TSX, 'prisma/seed.ts'], { cwd: naRaiz('api'), env: env.api })
  const hook = ativarHook()

  passo('subindo API, worker e front')
  const observar = [TSX, 'watch', '--clear-screen=false']
  const api = iniciar('api', 'api', [...observar, 'src/main.ts', MARCA], env.api)
  const worker = iniciar('worker', 'api', [...observar, 'src/jobs/triage-worker.ts', MARCA], env.api)
  const front = iniciar('front', 'web', [VITE, '--clearScreen', 'false', '--', MARCA], env.web)
  try {
    await Promise.all([
      aguardar(api, async () => (await fetch(`http://${HOST}:${portas.api}/api/health`)).ok),
      aguardar(front, async () => (await fetch(`http://${HOST}:${portas.web}/`)).ok),
      aguardar(worker, async () => fimDoLog('worker').includes('worker de triagem rodando')),
    ])
  } catch (erro) {
    await encerrarProcessos()
    throw erro
  }

  console.log(`
Balcão no ar nesta cópia (${PROJETO})

  Front:   http://localhost:${portas.web}
  API:     http://localhost:${portas.api}
  Banco:   ${env.api.DATABASE_URL}
  Anexos:  ${ANEXOS}
  Worker:  no ar, IA em modo ${env.api.AI_MODE === 'openai' ? 'openai' : 'fake'}
  Logs:    ${LOGS}
  Hook:    ${hook}

Derrubar: node scripts/derrubar.mjs`)
})
