// Roda o knip sem três tolerâncias dele, que dão como usada uma dependência que ninguém usa.
// Nada disto é API pública do knip. Ao trocar a versão dele, rode `node scripts/testar-gates.mjs G10`: os casos mostram se alguma voltou.
import fs from 'node:fs'
import { builtInCompilers } from '../../node_modules/knip/dist/compilers/index.js'
import { IGNORE_DEFINITELY_TYPED, IGNORED_DEPENDENCIES } from '../../node_modules/knip/dist/constants.js'
import { DependencyDeputy } from '../../node_modules/knip/dist/DependencyDeputy.js'

// 1. O par opcional de outra: o `openai` aceita o `ws`, e o `vite`, o `terser`. O par obrigatório segue valendo.
const paresDe = DependencyDeputy.prototype.getHostDependenciesFor
if (typeof paresDe !== 'function') throw new Error('o knip mudou por dentro: refaça scripts/gates/knip.mjs')
DependencyDeputy.prototype.getHostDependenciesFor = function (...args) {
  return paresDe.apply(this, args).filter((par) => par.isPeerOptional === false)
}

// 2. O compilador que só está declarado: sem arquivo .scss, ninguém usa o `sass`.
const arquivos = fs.readdirSync('src', { recursive: true })
for (const compilador of builtInCompilers) {
  if (!arquivos.some((arquivo) => compilador.extensions.some((extensao) => arquivo.endsWith(extensao)))) compilador.dependencies = []
}

// 3. Nomes que ele nunca cobra. O `typescript` fica, porque a G1 usa o de cada pacote, e o `@types/node` também, porque vale sem import.
IGNORED_DEPENDENCIES.delete('knip')
for (const nome of ['bun', 'jest']) IGNORE_DEFINITELY_TYPED.delete(nome)

await import('../../node_modules/knip/bin/knip.js')
