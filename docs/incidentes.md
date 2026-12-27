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

## 5. Porta conferida, mas não reservada

- **Agente:** Claude Code, ao escrever a subida. Quem percebeu foi a revisão externa.
- **O que aconteceu:** a subida conferia que as portas estavam livres, soltava as duas e só depois iniciava a API e o front. Duas cópias com o mesmo par preferido, subindo ao mesmo tempo, ficavam com as mesmas portas. As duas terminavam com sucesso, porque qualquer resposta HTTP no endereço servia de prova, mas só uma atendia.
- **O que impede a repetição:** a subida reserva o par até os serviços escutarem e só aceita como prova a linha que a API e o front desta cópia gravam no log. `scripts/testar-portas.mjs` provoca a disputa com duas cópias de verdade, e `docs/ambiente.md` manda rodá-lo a cada mudança na subida.
- **Commit:** `b623b40`

## 6. Gate que só reconhecia a violação escrita por extenso

- **Agente:** Claude Code, na primeira versão da G5, da G6, da G7 e da G10. Quem percebeu foi a revisão externa.
- **O que aconteceu:** a bateria testava as formas em que o agente pensou. Passavam `const { ['env']: v } = process`, `import(pacote)` com o nome numa constante, export sem uso em arquivo de teste e qualquer arquivo numa subpasta `dist`. E a lista final juntava várias violações do mesmo arquivo numa linha só, o que escondia as outras.
- **O que impede a repetição:** `scripts/gates/simbolos.mjs` segue o valor pelo símbolo do TypeScript, em vez de olhar o texto. A bateria ganhou 54 casos, com controles de código legítimo e casos que conferem a lista inteira, linha por linha.
- **Commit:** `b623b40`

## 7. O verificador trocava a chave pelo valor

- **Agente:** Claude Code, ao corrigir o incidente 6. Quem percebeu foram duas revisões externas.
- **O que aconteceu:** a correção cobriu as formas citadas na revisão, e não a regra. Em `import(pacotes[chave])`, o verificador lia o texto da chave no lugar do valor da propriedade: deixava passar o Express e reprovava um import do Zod cuja chave se chamava `express`. Também perdia `process` guardado numa propriedade.
- **O que impede a repetição:** `scripts/gates/simbolos.mjs` calcula os valores possíveis de cada expressão, e a bateria tem casos indiretos com a lista exata de violações e casos legítimos com os mesmos nomes. O que fica fora do alcance está escrito em `docs/gates.md`.
- **Commit:** `613788f`

## 8. Regra que só conferia o que a ferramenta mostra

- **Agente:** Claude Code, na G1, na G3, na G10, na G12, na G13 e na G14. Quem percebeu foram as mesmas revisões.
- **O que aconteceu:** cada regra parava no limite da ferramenta ou no exemplo que a motivou. O knip não acusa css nem json, o Vitest dá como certo um teste pulado, e a soma de dois projetos do `tsc` contava o mesmo erro duas vezes. O worker podia usar o Prisma importando o cliente do repositório, e um documento podia mandar rodar na raiz um script que só existe em outro pacote.
- **O que impede a repetição:** cada lacuna virou regra e caso em `scripts/gates/casos.mjs`, que passou a 196 casos.
- **Commit:** `613788f`

## 9. A reescrita que perdia o que a versão anterior barrava

- **Agente:** Claude Code, ao corrigir o incidente 7. Quem percebeu foram duas revisões externas.
- **O que aconteceu:** o verificador refeito deixou de acusar `import *` desestruturado e passou a reprovar import permitido. Ele também caía com código comum: uma função recursiva que espalha o próprio resultado bloqueava o commit. A bateria não viu nada disso, porque só tinha as formas em que alguém pensou. E o que o verificador não conseguia calcular passava em silêncio.
- **O que impede a repetição:** o verificador só segue os usos que conhece, e qualquer outro é acusado pela G15. A bateria gera programas, executa cada um e compara o que ele fez com o que o verificador disse. E cada caso que roda os gates tem limite de tempo, então um gate que trava também reprova.
- **Commit:** `a151631`

## 10. O valor padrão que "não era usado", e era

- **Agente:** Claude Code, ao refazer o verificador no incidente 9. Quem percebeu foram duas revisões externas.
- **O que aconteceu:** para não reprovar código permitido, o verificador passou a ignorar o valor padrão que parecia sobrar. Mas ele não sabia quando o valor de verdade podia faltar: `import(mapa[chave] ?? 'openai')` passava em silêncio, e a versão anterior barrava. O conserto sugerido listava as formas de faltar, e provas novas acharam formas fora da lista.
- **O que impede a repetição:** a regra foi invertida. O valor padrão conta sempre, e só fica de fora com a prova, em `scripts/gates/certeza.mjs`, de que nunca é usado. O que falta na prova faz acusar a mais, e não a menos. As formas que os ataques acharam entraram em `scripts/gates/casos.mjs` e em `scripts/gates/programas.mjs`.
- **Commit:** `0483d98`

## 11. O verificador lia a escrita como se fosse leitura

- **Agente:** Claude Code, ao refazer o verificador no incidente 9 e ao escrever a G12. Quem percebeu foi uma revisão externa.
- **O que aconteceu:** em `[a, process.env] = [1, {}]`, o verificador olhava a posição na lista, e não a propriedade escrita, e a troca do ambiente passava em silêncio. A G12 só via o cliente do Prisma já criado: um repositório podia repassar a classe, e o worker criava o próprio cliente. E a documentação dava como limite um exemplo que o verificador acusa, porque a frase foi escrita sem rodar o exemplo.
- **O que impede a repetição:** escrever dentro de uma lista, de um objeto ou de um laço dá o mesmo resultado que escrever direto, e a classe do Prisma conta como o cliente. Trocar um método no protótipo da linguagem virou erro de lint. A bateria ganhou 16 casos, 14 deles com formas que passavam, e cada frase nova de `docs/gates.md` teve o exemplo executado.
- **Commit:** `25825b9`

## 12. A dependência sem uso que o knip perdoava

- **Agente:** Claude Code, na primeira versão da G10. Quem percebeu foi uma revisão externa.
- **O que aconteceu:** a G10 repetia a resposta do knip, e ele dá como usada a dependência que é par opcional de outra. O `openai` aceita o `ws`, então declarar o `ws` na API sem usar passava em silêncio. O mesmo valia para o `sass` sem nenhum arquivo `.scss` e para o próprio `knip`. O incidente 2 já tinha mostrado duas listas que o knip não cobra, e ninguém procurou o resto.
- **O que impede a repetição:** a G10 roda o knip por `scripts/gates/knip.mjs`, que desliga essas tolerâncias. A bateria ganhou nove casos, cinco deles com dependências que passavam, e `docs/gates.md` diz o que continua sem cobrança.
- **Commit:** `237b9a0`

## 13. O que a ferramenta não olha: o merge sem hook e o arquivo aceito pelo nome

- **Agente:** Claude Code, na primeira versão do hook e da G10. Quem percebeu foi uma revisão externa.
- **O que aconteceu:** o Git não chama o `pre-commit` no commit de um merge sem conflito, e a documentação dizia "a cada commit". Dois ramos que passavam sozinhos podiam gravar juntos um erro de tipo. E o knip dava como entrada qualquer arquivo com certos nomes, como `*.bench.ts` ou `__mocks__/`, que o projeto não roda. A revisão achou cinco nomes. Ao procurar a causa, apareceram mais dois, `*.benchmark.ts` e `server.js`.
- **O que impede a repetição:** `.githooks/pre-merge-commit` roda as mesmas regras, e `docs/gates.md` diz depois de que comandos do Git é preciso rodar os gates à mão. A G14 aceita, num merge, o commit que chega pelo outro lado: sem isso, o hook novo barrava um merge correto, e foi outra revisão que viu. `scripts/gates/knip.mjs` desliga as entradas que valem só pelo nome. A bateria ganhou oito casos, e um deles faz merges de verdade num clone descartável.
- **Commit:** `1fba130`
