# Ambiente

## O que é de cada cópia

A identidade da cópia é um hash do caminho dela no disco (`scripts/lib/copia.mjs`). Dele saem:

| Recurso | Como se separa |
|---|---|
| Postgres | Um projeto do Compose por cópia: contêiner, rede e volume próprios. A porta é escolhida pelo Docker. |
| API e front | Um par de portas livres entre 20000 e 30199, guardado em `.balcao/portas.json` e reaproveitado na subida seguinte. |
| Anexos | `dados/anexos/`, dentro da cópia. |
| Worker | Um processo por cópia, ligado ao banco dela. |
| Configuração | `api/.env` e `web/.env.local`, gravados pela subida. |

Tudo escuta só em 127.0.0.1. Abra o front pelo endereço que a subida informa (`localhost`): a API aceita só essa origem no CORS.

Os processos levam uma marca da cópia na linha de comando. A derrubada procura essa marca, e não a porta. Por isso ela funciona mesmo se alguém apagar a pasta `.balcao/`.

## Como duas cópias não ficam com as mesmas portas

O par preferido sai do hash da cópia, e dois caminhos podem dar no mesmo par. A subida cuida disso em três passos (`scripts/lib/portas.mjs` e `scripts/subir.mjs`):

1. **Reserva.** Antes de conferir um par, a subida escuta numa porta de trava só dele, entre 14000 e 19099, e só a solta quando a API e o front estão no ar. Outra subida que queira o mesmo par passa para o seguinte. O sistema solta a trava quando o processo termina, mesmo com `kill -9`, então não sobra reserva órfã.
2. **Confirmação.** A subida só termina quando a API e o Vite dizem, no log daquela tentativa, que estão escutando nas portas do par. Uma resposta HTTP sozinha poderia ser de outro processo.
3. **Nova tentativa.** Se um programa de fora ocupar uma das portas nesse intervalo, a subida encerra só o que iniciou e tenta outro par, até cinco vezes. Migrations e seed não rodam de novo.

Ctrl+C no meio da subida encerra a API, o worker e o front que ela já tinha iniciado. O Postgres pode continuar no ar: suba de novo, ou rode `node scripts/derrubar.mjs` para parar também o banco.

Mexeu na subida, na derrubada ou em `scripts/lib/`? Rode `node scripts/testar-portas.mjs`. Ele cria duas cópias temporárias que preferem o mesmo par, provoca cada uma dessas situações e apaga tudo no fim. Precisa do Docker e leva um ou dois minutos.

## Subir de novo

`node scripts/subir.mjs` com tudo no ar reinicia a API, o worker e o front com o código atual e mantém banco, anexos e portas. A seed não duplica: devolve às três contas a senha e o papel originais e não mexe nos chamados que já existem.

Com o ambiente no ar, API, worker e front recarregam sozinhos quando um arquivo muda. Suba de novo depois de mudar dependência, `api/prisma/schema.prisma`, migration ou `api/.env`.

## Derrubar

- `node scripts/derrubar.mjs` guarda o banco e os anexos para a próxima subida.
- `node scripts/derrubar.mjs --apagar-dados` apaga os dois. Use antes de remover uma worktree, ou o volume do banco fica no Docker.

Derrube antes de mover ou apagar a pasta da cópia: a identidade vem do caminho.

## Logs

Ficam em `.balcao/logs/`: `api.log`, `worker.log`, `front.log` e um por etapa da subida.

## Migrations

Depois de mudar `api/prisma/schema.prisma`, com a cópia no ar, crie a migration e suba de novo:

```bash
cd api && node --env-file=.env node_modules/prisma/build/index.js migrate dev --name <nome-da-mudanca>
```

## Testes de integração

`npm --prefix api run test:integration` usa o banco `balcao_test` da cópia, que a própria suíte cria e migra. Precisa do Postgres no ar. Um dos testes provoca e-mail repetido, então a linha `Unique constraint failed` na saída é esperada: vale o resumo do fim.

## IA real

O padrão é `AI_MODE=fake`, sem chave. Para usar a OpenAI, edite `AI_MODE` e `OPENAI_API_KEY` em `api/.env` e suba de novo: a subida preserva os dois. Variável exportada no terminal não vale, para que uma chave sua não ligue a IA real sem querer.

Título com `[falha-ia]` faz a triagem falhar no modo fake.

## Problemas comuns

- **"O Docker não responde"**: inicie o Docker e suba de novo.
- **"Desisti depois de 5 pares de portas"**: algum programa está ocupando as portas durante a subida. Veja quais são no log que a mensagem mostra e suba de novo.
- **Um serviço "encerrou ao subir"**: a mensagem traz o fim do log. O resto está em `.balcao/logs/`.
- **Teste de ordenação da caixa-preta falha de vez em quando, no WSL**: o relógio do WSL às vezes volta alguns segundos, e o chamado novo fica com data anterior à do antigo. Confirme com `journalctl --since -10min | grep -i clock` e rode a suíte de novo. Se falhar sem salto de relógio, é erro de verdade.
- **Chamado parado em "Em triagem"**: veja `.balcao/logs/worker.log` e suba de novo.
