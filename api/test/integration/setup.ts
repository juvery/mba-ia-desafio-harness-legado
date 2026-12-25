import { execFileSync } from 'node:child_process'

/** Cria (se preciso) e migra o banco de teste desta cópia antes da suíte. */
export default function setup() {
  const url = process.env.DATABASE_URL_TEST
  if (!url) throw new Error('DATABASE_URL_TEST não definida: rode "node scripts/subir.mjs" nesta cópia')
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  })
}
