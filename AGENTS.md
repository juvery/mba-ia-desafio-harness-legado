# Balcão: guia para agentes

Central de chamados: API (Express, Prisma, Postgres) e worker de triagem em `api/`, front (React, Vite) em `web/`.
Este arquivo é o índice. O detalhe fica nos documentos do fim.

## Comandos

Rode na raiz, em Linux, macOS ou WSL.

| Para | Comando |
|---|---|
| Subir tudo, ou reiniciar com o código atual | `node scripts/subir.mjs` |
| Derrubar só esta cópia | `node scripts/derrubar.mjs` |
| Rodar todos os gates | `node scripts/gates.mjs` |
| Rodar só algumas regras | `node scripts/gates.mjs --so G1,G2` |
| Testar a API de fora, com ela no ar | `API_URL=<API que a subida informou> npm --prefix blackbox test` |

- A subida instala dependências, migra o banco, carrega a seed, ativa o hook e informa endereços, banco e anexos.
- Cada cópia ou worktree tem portas, banco, anexos e worker próprios. Não suponha porta: leia a saída da subida.
- Nunca encerre processo por porta nem por nome: pode ser de outra cópia. Use a derrubada.
- A caixa-preta precisa de `npm --prefix blackbox ci` antes da primeira vez.

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Camadas

- `api/src/http/`: rotas e middlewares. Chama serviço; não importa repositório nem Prisma.
- `api/src/services/`: regra de negócio. Não conhece Express, multer nem `api/src/http/`, nem por tipo.
- `api/src/repositories/`: único lugar que usa o Prisma.
- `api/src/integrations/`: único lugar que usa o pacote `openai`.
- `api/src/config/` e `web/src/config/`: únicos lugares que leem variável de ambiente.
- `api/src/domain/`: tipos e erros. Serviço lança `DomainError`; o status HTTP fica em `api/src/http/errors.ts`.
- `api/src/composition.ts`: liga as camadas. Serviço novo entra aqui e em `api/src/services/index.ts`.
- O front não importa nada de `api/`.
- Import com o nome do módulo à vista, e nunca o `process` inteiro numa função: o que o verificador não consegue conferir reprova (G15).

## Antes de terminar

1. `node scripts/gates.mjs` sem violação, também depois de `cherry-pick` e `rebase`, em que o hook pode não rodar. Corrija a causa: comentário de supressão também reprova (G13).
2. Mexeu na API: rode a caixa-preta. Rota, corpo, status e código de erro não mudam sem pedido.
3. Errou, e o harness não pegou: registre em `docs/incidentes.md` e mude o harness no mesmo trabalho.

## Onde está o detalhe

- `docs/arquitetura.md`: camadas, passo a passo de uma rota nova e contratos fáceis de quebrar.
- `docs/ambiente.md`: como as cópias se isolam, logs, testes de integração, IA real e problemas comuns.
- `docs/gates.md`: cada regra, a ferramenta dela, o hook e como testar os próprios gates.
- `docs/incidentes.md`: erros de agentes e a mudança que impede cada um.
