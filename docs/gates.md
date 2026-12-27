# Gates

`node scripts/gates.mjs` roda todas as verificações em paralelo, não para na primeira falha e termina com uma linha por violação. Não precisa de banco nem do ambiente no ar, só das dependências que a subida instala. Ferramenta que não roda conta como violação.

A linha traz a regra, o arquivo, a posição, quando a ferramenta informa, e o detalhe. Três erros no mesmo arquivo dão três linhas, na ordem das regras, dos arquivos e das linhas. Na dependência sem uso, o nome dela vem logo depois do `package.json`:

```
G2 api/src/services/<arquivo>.ts - linha 2: 'primeiro' is assigned a value but never used. (@typescript-eslint/no-unused-vars) (coluna 9)
G10 api/package.json <dependência> - linha 24: dependência sem uso
```

Um arquivo pode estar em mais de um projeto do TypeScript. O mesmo erro, com posição e mensagem iguais, conta uma vez só (`scripts/gates/diagnosticos.mjs`).

| Regra | O que barra | Ferramenta |
|---|---|---|
| G1 | Erro de tipo em `api/` e `web/` | `tsc`, um projeto por pacote e o `api/tsconfig.vitest.json` para as configurações do Vitest |
| G2 | Erro ou aviso de lint em `api/`, `web/` e `scripts/`, com variável, parâmetro ou import sem uso, `any` explícito e método trocado no protótipo da linguagem | ESLint, em `eslint.config.mjs` |
| G3 | Teste unitário da API falhando ou pulado | Vitest, com o relator `scripts/gates/relator-vitest.mjs` |
| G4 | `api/src/http/` importando Prisma ou repositório | Verificador próprio |
| G5 | `process.env` ou `import.meta.env` fora da pasta `config` | Verificador próprio |
| G6 | Serviço que conhece Express, multer ou `api/src/http/` | Verificador próprio |
| G7 | `openai` fora de `api/src/integrations/` | Verificador próprio |
| G8 | `web/` importando arquivo de `api/` | Verificador próprio |
| G9 | Import circular | Verificador próprio |
| G10 | Arquivo, export ou dependência sem uso, inclusive export em arquivo de teste | knip, por `scripts/gates/knip.mjs`, com `api/knip.json` e `web/knip.json`, e verificador próprio para css, json e imagem |
| G11 | Endereço fixo no código ou no `docker-compose.yml` | Verificador próprio |
| G12 | Prisma fora de `api/src/repositories/`, inclusive o cliente pronto, ou a classe dele, que outro repositório reexporte, estenda ou devolva | Verificador próprio |
| G13 | Supressão de gate e teste desligado | Verificador próprio |
| G14 | Documentação que cita o que não existe | Verificador próprio |
| G15 | Import ou leitura de ambiente que o verificador não consegue conferir | Verificador próprio |

O verificador próprio (`scripts/gates/arquitetura.mjs`) lê a árvore sintática de cada arquivo com o compilador do TypeScript. Assim ele conta toda forma de importar, inclusive as que somem do JavaScript gerado: `import type`, `import('x').Tipo`, `export from`, `require` e `import()`.

Quando o nome do módulo não está escrito ali mesmo, ou quando o `process` passa de mão em mão, ele segue o valor, sem executar nada do código analisado. São duas buscas, pelo símbolo que o TypeScript dá a cada nome:

- para trás, `scripts/gates/valores.mjs` calcula tudo o que o `x` de um `import(x)` pode valer;
- para a frente, `scripts/gates/fluxo.mjs` segue `process`, `import.meta`, `require` e o cliente do Prisma, uso por uso.

| O que ele acha | Resultado |
|---|---|
| Algo proibido chega lá | Acusa a regra que o proíbe: G4 a G9 ou G12 |
| Tudo o que pode chegar lá é permitido | Passa |
| Falta saber algum valor, ou o rastro se perde | Acusa a G15, além das regras do que já se conhece. A linha diz que invariantes daquela pasta estão em jogo |

Ele só segue os usos que conhece: constante, atribuição, objeto, lista, desestruturação, classe, argumento e retorno de função, arquivo do projeto. Qualquer outro, como entregar o `process` a uma biblioteca ou guardá-lo num `Map`, conta como rastro perdido. Assim, a forma em que ninguém pensou tende a virar G15, e não silêncio. A exceção é o Prisma: um repositório pode guardar o cliente ou entregá-lo a uma biblioteca sem erro nenhum, e por isso o rastro perdido dele não acusa nada.

Métodos de texto, como `join`, `trim`, `slice` e `replace`, são calculados quando tudo o que entra neles é conhecido: `['open', 'ai'].join('')` é G7.

Vale a origem, e não o nome: `{ express: 'zod' }['express']` carrega o Zod e passa, e uma variável local chamada `process` também. Vale a última definição de uma propriedade.

O valor padrão, em `{ a = x }`, `(a = x) =>`, `a ?? x` ou `a || x`, conta mesmo que hoje ninguém o use, e o mesmo vale para o que `{ ...a, ...b }` pode trocar. Só fica de fora quando o código prova que nunca é usado (`scripts/gates/certeza.mjs`):

| Conta, e é acusado num serviço | Não conta |
|---|---|
| `export const ler = (origem = process) => origem.env.PORT`: quem chama pode omitir | A mesma função sem `export`, se cada chamada no arquivo dá um valor |
| `(this.origem ?? process).env`: um campo pode ser lido antes de existir | `const { origem = process } = fixo`, com `fixo` escrito ali e que ninguém muda |

O knip só acusa arquivo de código. Em `api/src` e `web/src`, css, json e imagem contam como usados quando algum arquivo os importa, quando aparecem em `new URL('./arquivo', import.meta.url)` ou no `index.html`, ou quando um css em uso os cita em `@import` ou `url()`. Arquivo lido por `fs` ou achado por `import.meta.glob` com curinga é acusado, porque o nome dele não aparece no código.

Sozinho, o knip dá como usada a dependência que é par opcional de outra (o `openai` aceita o `ws`), o compilador de css que só está declarado (`sass`) e ele mesmo. `scripts/gates/knip.mjs` desliga essas três tolerâncias. Continuam sem cobrança o par obrigatório, como o `vite` na API, o `@types/node`, que vale sem import, e quatro ferramentas que o plugin de cada uma já dá como usadas: `git-hooks`, `hardhat`, `pre-commit` e `@fastify/pre-commit`.

Uma ferramenta pode carregar uma dependência que nenhum import cita, como o `terser` em `build: { minify: 'terser' }`. Ela é acusada: ponha o nome em `ignoreDependencies`, no `knip.json` do pacote, e o motivo aqui.

O `prisma` está em `ignoreDependencies`, no `api/knip.json`, porque quem sempre o usa é a subida, em `scripts/subir.mjs`, fora do pacote.

O knip também dá como entrada alguns arquivos só pelo nome, mesmo que ninguém os rode: `*.bench.ts`, `*.benchmark.ts`, `*.test-d.ts`, `*.spec-d.ts`, os de `__mocks__/`, o `src/vite-env.d.ts` e o `server.js` do pacote. O mesmo script desliga isso. É entrada o que o `knip.json` lista, o que um script npm roda, o que a configuração do Vitest cita, como em `setupFiles` ou num `include` próprio, e o arquivo de configuração de uma ferramenta do pacote, como `prisma.config.ts`.

O Vitest carrega um arquivo de `__mocks__/` sem que nenhum import o cite, e a G10 o acusa. O mesmo vale para o que ele roda pelo padrão, sem `include`: os `*.bench.ts` do `vitest bench` e os `*.test-d.ts` com o `typecheck` ligado. Se adotar um desses nomes, ponha o padrão em `"vitest": { "entry": [...] }`, no `api/knip.json`. O `.d.ts` que só tem declarações passa com qualquer nome, porque vale sem import.

Só ficam fora da análise `node_modules` e a saída dos builds, `api/dist/` e `web/dist/`. Uma pasta `dist` dentro de `src` é código como outro qualquer.

## As regras próprias

**G11, sem endereço fixo.** O Balcão tinha `localhost:4000` em três arquivos do front, `localhost:5173` no CORS e `/tmp/balcao/uploads` como valor padrão. Com duas cópias no ar, o front da segunda falava com a API da primeira, sem erro nenhum. A regra vale também para `config/`: um valor padrão ali esconde a variável que faltou.

**G12, Prisma só no repositório.** A G4 protege a camada HTTP, mas o worker criava um cliente próprio e gravava direto no banco. A consulta da triagem ficava fora dos repositórios e sem teste. Importar o cliente pronto de `api/src/repositories/prisma.ts` dá no mesmo e também é barrado, como o repositório que entrega a outro arquivo o cliente, uma tabela dele, a transação ou a classe `PrismaClient`, mesmo por uma classe que a estenda: com ela, o outro arquivo cria o próprio cliente. O verificador não separa as chamadas de uma função: se o repositório passa o cliente ou a classe por uma função genérica, quem usa essa mesma função também é acusado. Dê ao repositório uma função só dele.

**G13, nada escondido.** O `CLAUDE.md` antigo mandava usar `any` "para não travar a entrega". Barrado o `any`, o próximo atalho é o comentário de supressão, o teste desligado (`it.skip` ou `{ skip: true }`) ou a tag que faz o knip ignorar o export.

**G14, a documentação não mente.** O `CLAUDE.md` antigo citava pastas que não existiam (`controllers`, `store`, `tests`) e um script de migrate que ninguém criou. A regra confere caminhos, scripts npm (no pacote em que o comando roda: o do `--prefix`, o do `cd` ou a raiz) e links dos documentos, o limite de 60 linhas do `AGENTS.md` e os commits de `docs/incidentes.md`.

**G15, na dúvida, reprova.** O verificador deixava passar o que não conseguia calcular, e cada revisão achava uma forma nova: `import(pacote)` com o nome vindo de um objeto alterado, de um callback ou de uma classe derivada. Agora quem escreve o código precisa deixar o destino à vista:

| Reprova | Passa |
|---|---|
| `(nome: string) => import(nome)` | `(nome: 'zod' \| 'pino') => import(nome)`: o `tsc` cobra os nomes de quem chama |
| ``import(`./idiomas/${idioma}.json`)`` | O mesmo, com `idioma: 'pt' \| 'en'` |
| `import(nome as 'zod')`: a asserção não prova nada | `if (nome === 'zod') import(nome)`: a comparação prova |
| `registrar(process)`, com uma função de biblioteca | `registrar(process.pid)`, ou o valor pronto da configuração |

`vi.spyOn(process, 'exit')` e `once(process, 'SIGTERM')` também passam, porque dizem de que precisam. Em `config/`, onde ler o ambiente é permitido, o `process` pode ir a qualquer lugar.

Também não dá para conferir o que outro código pode trocar sem que se veja: um objeto que recebe pelo nome um `toString` que usa o `this`, e uma classe que estende o que uma função devolve, como em `extends comData(Base)`. Escreva a função no próprio objeto e a classe de cima pelo nome.

Os tipos das bibliotecas não são lidos. O que vem de `useState<Idioma>('pt')` ou de `z.infer` precisa passar por um nome com o tipo escrito: `const atual: Idioma = idioma`.

G4 a G9 e G12 não acusam dúvida: quem acusa é a G15. Quem filtra com `--so` precisa pedir a G15 junto.

Também vira G15 o que passa dos limites da análise: mais de 500 valores possíveis no mesmo lugar, mais de 100 combinações num método de texto, um texto com mais de 10 mil letras ou uma cadeia muito longa de chamadas num objeto que guarda o `process`. E a análise que leva mais de 60 segundos para, com uma linha que diz `não rodou`.

Seis coisas ficam sem conferir:

- código guardado em texto: `eval`, `new Function`;
- o que uma biblioteca faz por conta própria: `vi.importActual('openai')`;
- tipo que mente: um `any` posto num nome de tipo fechado, como `const c: { nome: 'zod' } = JSON.parse(texto)`, ou uma guarda escrita à mão, `(s): s is 'zod' => true`;
- o objeto global inteiro: `JSON.stringify(globalThis)`;
- método da linguagem trocado por um caminho indireto: `Object.assign(Array.prototype, …)`, `Object.getPrototypeOf([]).join = …`, `globalThis.String = …`, `Object.freeze = …`, ou um `join` que lê o `this`, posto numa lista que guarda o `process` e vira texto em `String(lista)`. A troca direta no protótipo, `Array.prototype.join = …`, é G2, e a de uma lista só, `lista.join = () => 'openai'`, é seguida como qualquer valor;
- o cliente do Prisma, ou a classe dele, que o repositório entrega por um caminho que o verificador não segue, como um `Map`, um `Proxy`, um `AsyncLocalStorage`, um `Reflect.construct`, uma biblioteca ou `export * from '@prisma/client'`.

Cada regra própria tem um exemplo em `exemplos-de-violacao/`:

```bash
git apply exemplos-de-violacao/G11-endereco-fixo.patch
node scripts/gates.mjs
git apply -R exemplos-de-violacao/G11-endereco-fixo.patch
```

## O hook

`.githooks/pre-commit` roda, a cada `git commit`, todas as regras menos G3 (testes) e G10 (código sem uso). As duas ficam para o comando completo, para permitir um commit parcial. A subida ativa os hooks com `git config core.hooksPath .githooks`.

Ele confere o conteúdo do índice, não o da pasta: erro que entrou com `git add` e foi corrigido só no disco continua barrado.

No commit de um merge sem conflito, o Git não chama o `pre-commit`, e sim o `.githooks/pre-merge-commit`, que roda as mesmas regras. Dois ramos que passam sozinhos podem quebrar juntos. Se o merge for barrado, corrija, rode `git add` e `git commit`, ou desista com `git merge --abort`. Num merge, a G14 aceita também o commit de incidente que chega pelo ramo que está entrando.

`git cherry-pick`, `git revert`, `git rebase` e `git am` podem gravar commits sem chamar nenhum dos dois. Depois deles, rode `node scripts/gates.mjs`.

## Testar os próprios gates

Uma opção errada desliga uma regra sem aviso. Depois de mexer em `scripts/gates.mjs`, `scripts/gates/`, `eslint.config.mjs`, `tsconfig.json`, `knip.json` ou `.gitignore`, rode os dois:

```bash
node scripts/testar-gates.mjs
bash kit-gates/verificar.sh . "node scripts/gates.mjs"
```

O primeiro planta as violações de `scripts/gates/casos.mjs` numa árvore à parte, sem tocar na sua pasta, e testa o hook do merge num clone descartável. O segundo é o kit do repositório base e exige `git status` limpo. Um caso que roda os gates e passa de 3 minutos conta como erro. Achou uma violação que passa? Acrescente o caso antes de corrigir a regra.

A bateria também gera mais de 1.500 programas que levam um nome, o `process` ou o `require` por caminhos indiretos, executa cada um e compara o que ele fez com o que o verificador disse. Essa parte não tem limite de tempo. As formas estão em `scripts/gates/programas.mjs`: acrescente ali a que descobrir. Depois de mexer em `valores.mjs`, `certeza.mjs` ou `fluxo.mjs`, rode mais programas, com outra semente:

```bash
node scripts/gates/programas.mjs 5000 42
```
