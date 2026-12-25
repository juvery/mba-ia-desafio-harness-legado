import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  // web/.env.local é gravado por scripts/subir.mjs com os endereços desta cópia.
  const env = loadEnv(mode, '.', 'WEB_')
  return {
    plugins: [react()],
    server: {
      host: env.WEB_HOST || undefined,
      port: Number(env.WEB_PORT) || undefined,
      strictPort: true,
    },
  }
})
