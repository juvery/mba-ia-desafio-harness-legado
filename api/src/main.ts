import { services } from './composition'
import { env } from './config/env'
import { createApp } from './http/app'

const app = createApp(services, env)

function onListen() {
  // scripts/subir.mjs espera esta linha no log: é a prova de que quem escuta na porta é esta API.
  console.log(`API no ar na porta ${env.port}`)
}

if (env.host) app.listen(env.port, env.host, onListen)
else app.listen(env.port, onListen)
