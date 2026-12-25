# Registro de incidentes

Erros reais de agentes neste repositório e a mudança no harness que impede a repetição. Entrada nova vai no fim, com o commit da mudança. A G14 confere se o commit existe nesta branch e se mexe no harness.

## 1. A regra da documentação aprovava qualquer coisa dentro do hook

- **Agente:** Claude Code, ao escrever a G14.
- **O que aconteceu:** a regra aceita caminho que o `.gitignore` conhece, porque `api/.env` só nasce na subida. No hook, a árvore conferida fica dentro de `.balcao/`, que é ignorada. Para o Git, ali todo caminho é ignorado, e a regra passava com qualquer mentira. Rodada à mão, na raiz, ela funcionava.
- **O que impede a repetição:** a pergunta ao Git é feita a partir da raiz do repositório. E `scripts/testar-gates.mjs` passou a plantar cada violação numa árvore igual à do hook: foi ele que mostrou o erro.
- **Commit:** `600281b`

## 2. Gates configurados confiando no padrão da ferramenta

- **Agente:** Claude Code, na primeira versão da G1 e da G10.
- **O que aconteceu:** os gates barravam os exemplos óbvios, mas quatro violações passavam. O `tsc` com `skipLibCheck` não confere nem os `.d.ts` do próprio projeto. O knip não cobra dependência opcional nem dependência par, e deixa de acusar o export que tem a tag `@public`.
- **O que impede a repetição:** a G1 desliga `skipLibCheck` e descarta só erro de biblioteca, a G10 confere as duas listas de dependência que faltavam e a G13 barra a tag. Cada caso ficou em `scripts/gates/casos.mjs`, e `docs/gates.md` manda rodar essa bateria a cada mudança de configuração.
- **Commit:** `600281b`

## 3. Tempo medido com o relógio de parede

- **Agente:** Claude Code, nos scripts de subida e de gates.
- **O que aconteceu:** o resumo dos gates mostrou o lint terminando em -1,8 s. O relógio do WSL volta alguns segundos de vez em quando, e os scripts usavam `Date.now()`. Na subida, a mesma conta decidia quanto esperar pela API, e um salto faria a espera acabar antes ou depois da hora.
- **O que impede a repetição:** os scripts usam `performance.now()`, que não volta, e o lint (G2) reprova `Date.now()` em `scripts/`.
- **Commit:** `3e8f5db`

## 4. O guia de arquitetura mandava pôr o tipo no lugar errado

- **Agente:** Claude Code, ao escrever `docs/arquitetura.md`. Quem percebeu foi outro agente, numa tarefa de teste, só com o `AGENTS.md` como guia.
- **O que aconteceu:** o guia dizia que o tipo do contrato do front fica em `web/src/domain/`, mas o de chamado está em `web/src/api/tickets.ts`. Também não dizia onde pôr a regra de permissão nem o que mudar para acrescentar um campo. A G14 não pega esse tipo de erro: os dois caminhos existem.
- **O que impede a repetição:** o guia foi corrigido e ganhou o passo a passo de campo novo, com o ponto que o compilador não acusa (`toTicketJson`).
- **Commit:** `546ddfa`
