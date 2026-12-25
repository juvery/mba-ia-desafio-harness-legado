import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Um it.only esquecido faria a G3 passar sem rodar o resto.
    allowOnly: false,
  },
})
