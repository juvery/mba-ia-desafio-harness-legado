// Roda os gates sobre o conteúdo do índice do Git. É o que o hook .githooks/pre-commit chama.
// Conferir a árvore de trabalho deixaria passar um erro já preparado com git add e corrigido só no disco.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { arvoreDoIndice } from './lib/arvore.mjs'
import { principal } from './lib/copia.mjs'

await principal(async () => {
  const pasta = arvoreDoIndice()
  try {
    const { status } = spawnSync(process.execPath, [path.join(import.meta.dirname, 'gates.mjs'), '--raiz', pasta, ...process.argv.slice(2)], { stdio: ['ignore', 'inherit', 'inherit'] })
    process.exitCode = status ?? 1
    if (status !== 0) console.error('\nCommit bloqueado pelos gates. Corrija, rode "git add" de novo e repita o commit.')
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true })
  }
})
