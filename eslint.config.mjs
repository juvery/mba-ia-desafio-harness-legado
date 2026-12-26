import js from '@eslint/js'
import globals from 'globals'
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

export default defineConfig([
  // Só o que é instalado ou gerado. Arquivo de código não entra aqui: a G2 vale para todos.
  globalIgnores(['api/dist/', 'web/dist/']),
  {
    files: ['**/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      // O verificador de arquitetura calcula join, trim e outros métodos: trocá-los faria a conta dele mentir.
      'no-extend-native': 'error',
      // O prefixo _ vale só para parâmetro que a assinatura obriga a existir (ex.: o `next` do Express).
      '@typescript-eslint/no-unused-vars': ['error', { args: 'all', argsIgnorePattern: '^_', caughtErrors: 'all' }],
    },
  },
  {
    files: ['scripts/**/*.mjs', '**/*.{js,mjs,cjs}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['scripts/**/*.mjs'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: 'No WSL o relógio de parede salta. Para medir ou esperar, use performance.now().' },
      ],
    },
  },
])
