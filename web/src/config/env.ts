// Sem valor padrão de propósito: com um endereço fixo aqui, o front de uma cópia falaria com a API de outra.
const apiUrl: string | undefined = import.meta.env.VITE_API_URL

if (!apiUrl) {
  throw new Error('VITE_API_URL não definida. Suba o front com "node scripts/subir.mjs".')
}

export const API_URL = apiUrl
