# Arquitetura

```
http ──> services ──> repositories ──> Prisma
              └─────> integrations ──> OpenAI ou fake
domain: tipos e erros, usados por todas
config: variáveis de ambiente, lidas só por composition, pelas entradas e pelo cliente do Prisma
```

`api/src/composition.ts` cria repositórios, cliente de IA e serviços, e entrega tudo pronto a quem precisa:

- `api/src/main.ts` passa os serviços para `createApp`, em `api/src/http/app.ts`;
- `api/src/jobs/triage-worker.ts` chama `triage.runOnce()` em laço, num processo separado.

Cada serviço recebe as dependências no construtor. Por isso o teste unitário usa repositório falso e roda sem banco e sem `api/.env`. Não importe `api/src/config/env.ts` nem `api/src/composition.ts` num serviço ou num teste unitário: a configuração é validada no import, e o teste passaria a exigir um ambiente.

## Como acrescentar uma rota

1. Consulta nova: método na interface e na classe em `api/src/repositories/`.
2. Regra: método em `api/src/services/`, com teste ao lado (`*.test.ts`). Erro esperado é `DomainError`.
   Permissão que depende do chamado ou de dado do banco também fica aqui. `requireRole`, na rota, é só para uma rota inteira de um papel, como a de estatísticas.
3. Rota: arquivo em `api/src/http/routes/`, com `asyncHandler` e `currentUser(req)`.
4. Serviço novo: registre em `api/src/services/index.ts` e em `api/src/composition.ts`.
5. Rota em arquivo novo: registre em `api/src/http/app.ts`.
6. Código de erro novo: acrescente em `api/src/domain/errors.ts`. O compilador cobra o status em `api/src/http/errors.ts`.

7. Contrato novo: caso na suíte `blackbox/`. Nenhum gate cobra esse passo.

No front, a chamada à API e o tipo da resposta dela ficam em `web/src/api/`. Em `web/src/domain/` ficam só os tipos que mais de um arquivo usa, como status, categoria e prioridade.

## Como acrescentar um campo ao chamado

1. `api/prisma/schema.prisma` e a migration (o comando está em `docs/ambiente.md`).
2. `Ticket`, em `api/src/domain/ticket.ts`, e `TicketUpdate`, em `api/src/repositories/ticket-repository.ts`, se o campo muda depois da criação.
3. `toTicketJson`, em `api/src/http/routes/tickets.ts`: a lista de campos é explícita, e o compilador não acusa o que ficou de fora.
4. O repositório falso de `api/src/services/ticket-service.test.ts`.
5. `Ticket`, em `web/src/api/tickets.ts`, e a tela.
6. `api/prisma/seed.ts`, se os chamados da seed precisam do campo.

## Contratos fáceis de quebrar

A suíte `blackbox/` cobre quase todos. Estes dependem de ordem ou de detalhe:

- O acesso ao chamado é conferido antes do arquivo enviado: quem não vê o chamado recebe 404, não 413 ou 422.
- Na sugestão de resposta, o 403 do cliente vem antes do 404 do chamado.
- Ao resolver, quem não assumiu recebe 403 antes do 409 da transição.
- O limite de 5 MB fica no serviço (413). Um limite no multer responderia 422.
- O detalhe do chamado devolve o anexo inteiro, inclusive `storedName`.
- O download usa a opção `root` de `res.sendFile`. Sem ela, o Express responde 404 quando a cópia fica dentro de uma pasta oculta, como `.claude/worktrees/`.
