// Testa o hook do commit de merge, num clone descartável: ramos que passam sozinhos e que, juntos, quebram os tipos ou não.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { cloneDeTrabalho } from '../lib/arvore.mjs'
import { verificarDocumentacao } from './documentacao.mjs'

const NOME = 'api/src/domain/caso-nome.ts'
const USO = 'api/src/domain/caso-uso.ts'
const INCIDENTES = 'docs/incidentes.md'
// O clone nasce com o ramo atual, que pode ter qualquer nome.
const [RAMO_USO, RAMO_NOME, RAMO_BOM] = ['uso', 'nome', 'bom'].map((nome) => `caso-do-merge-${nome}`)

export async function conferirMerge(limite) {
  const pasta = cloneDeTrabalho()
  const git = (...args) => new Promise((resolve) => execFile('git', args, { cwd: pasta, timeout: limite }, (erro, saida, avisos) => resolve({ ok: !erro, saida: `${saida}${avisos}${erro?.killed ? 'passou do limite de tempo' : ''}`.trim() })))
  const preparar = async (...args) => {
    const { ok, saida } = await git(...args)
    if (!ok) throw new Error(`git ${args[0]}: ${saida}`)
    return saida
  }
  // Sem o hook: aqui só interessa o commit que o próprio merge grava.
  const gravar = async (arquivo, codigo) => {
    fs.writeFileSync(path.join(pasta, arquivo), codigo)
    await preparar('add', arquivo)
    await preparar('commit', '--quiet', '--no-verify', '--message', arquivo)
  }
  try {
    for (const [chave, valor] of [['user.name', 'teste'], ['user.email', 'teste@example.invalid'], ['commit.gpgSign', 'false'], ['core.hooksPath', '.githooks']]) await preparar('config', chave, valor)
    await preparar('switch', '--quiet', '--create', RAMO_USO)
    await gravar(NOME, 'export const antigo = 1\n')
    await preparar('switch', '--quiet', '--create', RAMO_NOME)
    await gravar(NOME, 'export const novo = 1\n')
    // Um ramo que não quebra nada e traz um incidente novo: o commit que ele cita só entra no histórico com o merge.
    await preparar('switch', '--quiet', '--create', RAMO_BOM, RAMO_USO)
    await gravar('docs/caso.md', '# Caso\n')
    await gravar(INCIDENTES, `${fs.readFileSync(path.join(pasta, INCIDENTES), 'utf8')}\n- **Commit:** \`${(await preparar('rev-parse', 'HEAD')).slice(0, 7)}\`\n`)
    await preparar('switch', '--quiet', RAMO_USO)
    await gravar(USO, "import { antigo } from './caso-nome'\nexport const dobro = antigo * 2\n")
    const antes = await preparar('rev-parse', 'HEAD')

    const problemas = []
    const ruim = await git('merge', '--no-ff', '--no-edit', RAMO_NOME)
    if (ruim.ok || (await preparar('rev-parse', 'HEAD')) !== antes) problemas.push('o merge que quebra os tipos foi gravado')
    else if (!ruim.saida.includes(`G1 ${USO} `)) problemas.push(`o merge parou sem a linha da G1: ${ruim.saida}`)
    await git('merge', '--abort')
    await preparar('reset', '--quiet', '--keep', antes)

    await preparar('merge', '--no-ff', '--no-commit', RAMO_BOM)
    for (const { detalhe } of verificarDocumentacao(pasta)) if (detalhe.includes('histórico')) problemas.push(`com o merge pendente, a G14 acusa: ${detalhe}`)
    await preparar('merge', '--abort')
    const bom = await git('merge', '--no-ff', '--no-edit', RAMO_BOM)
    if (!bom.ok || (await preparar('rev-list', '--count', '--merges', `${antes}..HEAD`)) !== '1') problemas.push(`o merge que não quebra nada não foi gravado: ${bom.saida}`)
    return problemas
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true })
  }
}
