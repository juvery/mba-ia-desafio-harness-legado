// Derruba tudo que a subida desta cópia iniciou. Não toca em outras cópias.
//   node scripts/derrubar.mjs                  mantém o banco e os anexos para a próxima subida
//   node scripts/derrubar.mjs --apagar-dados   apaga também o banco e os anexos desta cópia
import fs from 'node:fs'
import { parseArgs } from 'node:util'
import { compose, DADOS, encerrarProcessos, ErroDeAmbiente, executar, exigirDocker, principal, PROJETO } from './lib/copia.mjs'

await principal(async () => {
  const { values: opcoes } = parseArgs({ options: { 'apagar-dados': { type: 'boolean', default: false } } })
  const apagar = opcoes['apagar-dados']

  const processos = await encerrarProcessos()
  console.log(`- API, worker e front: ${processos > 0 ? 'encerrados' : 'não estavam no ar'}`)

  exigirDocker()
  const { ok, erro } = executar('docker', compose('down', '--remove-orphans', ...(apagar ? ['--volumes'] : [])))
  if (!ok) throw new ErroDeAmbiente(`O Postgres não caiu: ${erro}`)
  if (apagar) fs.rmSync(DADOS, { recursive: true, force: true })
  console.log(`- Postgres: derrubado${apagar ? ', com o banco e os anexos apagados' : ' (banco e anexos preservados)'}`)
  console.log(`\nBalcão derrubado nesta cópia (${PROJETO}).`)
})
