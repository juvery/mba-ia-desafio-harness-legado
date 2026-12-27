// G14: a documentação não mente. Confere caminhos, comandos e links citados e os commits do registro de incidentes.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const LIMITE_DO_AGENTS = 60
const DO_HARNESS = /^(?:scripts\/|\.githooks\/|exemplos-de-violacao\/|docs\/|AGENTS\.md|CLAUDE\.md|eslint\.config\.mjs|package\.json|docker-compose\.yml|(?:api|web)\/(?:knip\.json|tsconfig\.json|vitest\.config\.mts))/

const DO_NPM = /^(?:test|start|stop|restart)$/

/** Scripts npm de um trecho, cada um com o pacote em que roda: o de --prefix, ou a pasta em que um cd anterior deixou. */
function scriptsCitados(trecho) {
  const achados = []
  let pasta = '.'
  for (const comando of trecho.split(/&&|\|\||[;|\n()]/)) {
    const palavras = comando.trim().split(/\s+/)
    if (palavras[0] === 'cd' && palavras[1]) pasta = path.posix.join(pasta, palavras[1])
    const inicio = palavras.indexOf('npm')
    if (inicio < 0) continue
    const args = palavras.slice(inicio + 1)
    const prefixo = args.findIndex((a) => a === '--prefix' || a === '-C')
    const pacote = path.posix.join(pasta, prefixo < 0 ? '.' : (args.splice(prefixo, 2)[1] ?? '.'))
    const [acao, alvo] = args.filter((a) => !a.startsWith('-'))
    const nome = acao === 'run' || acao === 'run-script' ? alvo : DO_NPM.test(acao) ? acao : undefined
    // <placeholder> fica para quem preenche.
    if (nome && !/[<>$]/.test(pacote + nome)) achados.push({ pacote: pacote.replace(/\/$/, ''), nome })
  }
  return achados
}

export function verificarDocumentacao(raiz) {
  const violacoes = []
  const acusar = (arquivo, detalhe) => violacoes.push({ regra: 'G14', arquivo, detalhe })
  const git = (...args) => spawnSync('git', args, { cwd: raiz, encoding: 'utf8' })
  const existe = (relativo) => fs.existsSync(path.join(raiz, relativo))
  // api/.env, dados/ e afins nascem na subida: valem se o .gitignore os conhece. A pergunta é feita a partir da raiz do
  // repositório: no hook, a árvore conferida fica dentro de .balcao/, onde o Git considera tudo ignorado.
  const topo = git('rev-parse', '--show-toplevel').stdout.trim() || raiz
  const nasceNaSubida = (relativo) => spawnSync('git', ['check-ignore', '-q', '--no-index', relativo], { cwd: topo }).status === 0
  const ler = (relativo) => fs.readFileSync(path.join(raiz, relativo), 'utf8')

  for (const nome of ['AGENTS.md', 'CLAUDE.md', 'README.md', 'docs/incidentes.md']) if (!existe(nome)) acusar(nome, 'arquivo obrigatório não existe')
  if (existe('AGENTS.md')) {
    const linhas = ler('AGENTS.md').trimEnd().split('\n').length
    if (linhas > LIMITE_DO_AGENTS) acusar('AGENTS.md', `${linhas} linhas, e o limite é ${LIMITE_DO_AGENTS}: mova o detalhe para docs/`)
  }
  if (existe('CLAUDE.md') && !(ler('CLAUDE.md').includes('](AGENTS.md)') && ler('CLAUDE.md').trimEnd().split('\n').length <= 10)) {
    acusar('CLAUDE.md', 'deve só apontar para o AGENTS.md: instrução em dois lugares desatualiza em um deles')
  }

  const pastas = fs.readdirSync(raiz, { withFileTypes: true }).filter((i) => i.isDirectory() && !['.git', 'node_modules'].includes(i.name)).map((i) => i.name)
  const comecaNoRepositorio = new RegExp(`^(?:${pastas.map((p) => p.replaceAll('.', '\\.')).join('|')}|dados|\\.balcao)/`)
  const scripts = (pacote) => (existe(`${pacote}/package.json`) ? Object.keys(JSON.parse(ler(`${pacote}/package.json`)).scripts ?? {}) : [])

  const documentos = ['AGENTS.md', 'CLAUDE.md', 'README.md', ...(existe('docs') ? fs.readdirSync(path.join(raiz, 'docs')).filter((n) => n.endsWith('.md')).map((n) => `docs/${n}`) : [])]
  for (const documento of documentos.filter(existe)) {
    const texto = ler(documento)
    const blocos = [...texto.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)].map((m) => m[1])
    const trechos = [...texto.replace(/^```[\s\S]*?^```/gm, '').matchAll(/`([^`\n]+)`/g)].map((m) => m[1])

    for (const palavra of new Set([...blocos, ...trechos].flatMap((t) => t.split(/\s+/)))) {
      const limpa = palavra.replace(/^["'(]+|["'),;:.]+$/g, '').replace(/^\.\//, '').replace(/:\d+$/, '')
      // <placeholder>, glob e variável ficam para quem preenche.
      if (/[<>*$|{}]/.test(limpa)) continue
      if ((comecaNoRepositorio.test(limpa) || /^[\w.-]+\.(?:md|json|yml|mjs)$/.test(limpa)) && !existe(limpa) && !nasceNaSubida(limpa)) {
        // Nome de arquivo solto pode ser de uma subpasta citada na mesma frase: só a raiz é cobrada no AGENTS.md.
        if (limpa.includes('/') || documento === 'AGENTS.md') acusar(documento, `cita "${limpa}", que não existe`)
      }
    }
    for (const { pacote, nome } of [...blocos, ...trechos].flatMap(scriptsCitados)) {
      if (!scripts(pacote).includes(nome)) acusar(documento, `cita o script npm "${nome}", que não existe ${pacote === '.' ? 'na raiz' : `em ${pacote}/`}`)
    }
    for (const [, alvo] of texto.matchAll(/\]\(([^)#\s]+)[^)]*\)/g)) {
      if (/^[a-z]+:/.test(alvo)) continue
      if (!fs.existsSync(path.join(raiz, path.dirname(documento), alvo))) acusar(documento, `tem link para "${alvo}", que não existe`)
    }
  }

  // Clone raso não tem o histórico: ali não dá para conferir os commits.
  if (existe('docs/incidentes.md') && git('rev-parse', '--is-shallow-repository').stdout.trim() === 'false') {
    const commits = [...ler('docs/incidentes.md').matchAll(/`([0-9a-f]{7,40})`/g)].map((m) => m[1])
    // Num merge, o commit citado pode chegar pelo outro lado. No hook do merge o MERGE_HEAD ainda não existe: o Git diz quem entra em GITHEAD_<hash>.
    const pendente = path.resolve(raiz, git('rev-parse', '--git-path', 'MERGE_HEAD').stdout.trim())
    const entrando = Object.keys(process.env).filter((nome) => nome.startsWith('GITHEAD_')).map((nome) => nome.slice('GITHEAD_'.length))
    if (fs.existsSync(pendente)) entrando.push(...fs.readFileSync(pendente, 'utf8').trim().split('\n'))
    for (const commit of new Set(commits)) {
      if (!['HEAD', ...entrando].some((ponta) => git('merge-base', '--is-ancestor', commit, ponta).status === 0)) acusar('docs/incidentes.md', `o commit ${commit} não está no histórico desta branch`)
      else if (!git('show', '--name-only', '--format=', commit).stdout.split('\n').some((a) => DO_HARNESS.test(a))) acusar('docs/incidentes.md', `o commit ${commit} não mexe no harness`)
    }
  }
  return violacoes
}
