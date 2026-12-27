// Cópia avulsa dos arquivos do repositório, para rodar os gates sem tocar na árvore de trabalho.
// Fica dentro de .balcao/ e usa os node_modules desta cópia por link simbólico.
import fs from 'node:fs'
import path from 'node:path'
import { ErroDeAmbiente, ESTADO, executar, RAIZ } from './copia.mjs'

function git(...args) {
  const r = executar('git', args)
  if (!r.ok) throw new ErroDeAmbiente(`git ${args[0]}: ${r.erro}`)
  return r.saida
}

function ligarDependencias(pasta) {
  for (const modulos of ['node_modules', 'api/node_modules', 'web/node_modules']) {
    if (fs.existsSync(path.join(RAIZ, modulos)) && fs.existsSync(path.dirname(path.join(pasta, modulos)))) {
      fs.symlinkSync(path.join(RAIZ, modulos), path.join(pasta, modulos))
    }
  }
}

function novaPasta() {
  fs.mkdirSync(ESTADO, { recursive: true })
  return fs.mkdtempSync(path.join(ESTADO, 'arvore-'))
}

/** O que está no índice, ou seja, o que o commit vai gravar. */
export function arvoreDoIndice() {
  const pasta = novaPasta()
  git('checkout-index', '--all', '--force', `--prefix=${path.relative(RAIZ, pasta)}/`)
  ligarDependencias(pasta)
  return pasta
}

/** Copia para `destino` o que está na árvore de trabalho, com os arquivos novos e sem os ignorados. */
export function copiarArquivos(destino) {
  for (const arquivo of git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0')) {
    if (!arquivo || !fs.existsSync(path.join(RAIZ, arquivo))) continue
    fs.mkdirSync(path.dirname(path.join(destino, arquivo)), { recursive: true })
    fs.copyFileSync(path.join(RAIZ, arquivo), path.join(destino, arquivo))
  }
}

/** Um clone com o histórico e, ainda sem commit, o que está na árvore de trabalho: nele dá para testar o hook. */
export function cloneDeTrabalho() {
  const pasta = novaPasta()
  git('clone', '--quiet', '--shared', RAIZ, pasta)
  copiarArquivos(pasta)
  for (const apagado of git('ls-files', '-z', '--deleted').split('\0')) if (apagado) fs.rmSync(path.join(pasta, apagado), { force: true })
  ligarDependencias(pasta)
  return pasta
}

/** A árvore de trabalho, com as dependências desta cópia. */
export function arvoreDeTrabalho() {
  const pasta = novaPasta()
  copiarArquivos(pasta)
  ligarDependencias(pasta)
  return pasta
}
