import path from 'node:path'
import { z } from 'zod'

// Sem valor padrão para o que muda de uma cópia para outra: faltou, a API não sobe.
// Um padrão aqui faria duas cópias dividirem porta, banco ou anexos sem ninguém perceber.
const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().min(1).max(65535),
  UPLOAD_DIR: z.string().min(1),
  WEB_ORIGIN: z.string().min(1),
  HOST: z.string().optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  JWT_SECRET: z.string().optional(),
  AI_MODE: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  TRIAGE_INTERVAL_MS: z.string().optional(),
})

const lido = schema.parse(process.env)

export const env = {
  databaseUrl: lido.DATABASE_URL,
  nodeEnv: lido.NODE_ENV,
  host: lido.HOST || undefined,
  port: lido.PORT,
  uploadDir: path.resolve(lido.UPLOAD_DIR),
  webOrigin: lido.WEB_ORIGIN,
  jwtSecret: lido.JWT_SECRET || 'dev-secret',
  ai: { mode: lido.AI_MODE === 'openai' ? ('openai' as const) : ('fake' as const), openaiApiKey: lido.OPENAI_API_KEY },
  triageIntervalMs: Number(lido.TRIAGE_INTERVAL_MS || 2000),
}
