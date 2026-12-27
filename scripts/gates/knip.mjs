// Roda o knip sem quatro tolerâncias dele, que dão como usado o que ninguém usa: três de dependência e uma de arquivo.
// Nada disto é API pública do knip. Ao trocar a versão dele, rode `node scripts/testar-gates.mjs G10`: os casos mostram se alguma voltou.
import fs from 'node:fs'
import { builtInCompilers } from '../../node_modules/knip/dist/compilers/index.js'
import { IGNORE_DEFINITELY_TYPED, IGNORED_DEPENDENCIES } from '../../node_modules/knip/dist/constants.js'
import { DependencyDeputy } from '../../node_modules/knip/dist/DependencyDeputy.js'
import { Plugins } from '../../node_modules/knip/dist/plugins/index.js'

const mudou = () => new Error('o knip mudou por dentro: refaça scripts/gates/knip.mjs')

// 1. O par opcional de outra: o `openai` aceita o `ws`, e o `vite`, o `terser`. O par obrigatório segue valendo.
const paresDe = DependencyDeputy.prototype.getHostDependenciesFor
if (typeof paresDe !== 'function') throw mudou()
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

// 4. O arquivo que ele dá como entrada só pelo nome, sem que nada aqui o rode. Entrada é o que o knip.json lista e o que a configuração de uma ferramenta pede.
const SO_PELO_NOME = ['/src/vite-env.d.ts', '/**/__mocks__/**/*.?(c|m)[jt]s?(x)', '/**/*.{bench,benchmark}.?(c|m)[jt]s?(x)', '/**/*.{test,spec}-d.?(c|m)[jt]s?(x)']
// Sem `include` na configuração, um padrão só junta os testes e os outros nomes. `vitest run` roda apenas os testes.
const soTestes = (padrao) => padrao.replace('{bench,benchmark,test,test-d,spec,spec-d}', '{test,spec}')
const valePeloNome = (padrao) => SO_PELO_NOME.some((nome) => `/${padrao}`.endsWith(nome))
for (const plugin of [Plugins.vite, Plugins.vitest]) {
  const entradasDe = plugin?.resolveConfig
  if (typeof entradasDe !== 'function') throw mudou()
  plugin.resolveConfig = async (...args) => {
    const entradas = await entradasDe(...args)
    return entradas.filter((e) => e.type !== 'entry' || !valePeloNome(e.specifier)).map((e) => (e.type === 'entry' ? { ...e, specifier: soTestes(e.specifier) } : e))
  }
}
if (!Array.isArray(Plugins.node?.entry) || !Array.isArray(Plugins.vitest.entry)) throw mudou()
Plugins.vitest.entry = Plugins.vitest.entry.filter((padrao) => !valePeloNome(padrao)).map(soTestes)
Plugins.node.entry.length = 0 // o server.js; a lista é a mesma que o plugin lê por dentro

await import('../../node_modules/knip/bin/knip.js')
