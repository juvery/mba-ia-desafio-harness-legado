# Balcão

Central de chamados. Clientes abrem chamados, uma IA faz a triagem (categoria e prioridade) em segundo plano, atendentes assumem, respondem e resolvem, e o admin acompanha as estatísticas.

- `api/`: API em Express, Prisma e Postgres, e o worker de triagem.
- `web/`: front em React e Vite.
- `blackbox/`: testes caixa-preta da API.
- `scripts/`: o harness, com a subida, a derrubada e os gates.

O sistema é o do [repositório base](https://github.com/devfullcycle/mba-ia-desafio-harness-legado). O que este fork acrescenta é o harness: qualquer pessoa ou agente sobe o ambiente, mexe no código e prova que não quebrou nada, com várias cópias no ar ao mesmo tempo. O enunciado está em [ENUNCIADO.md](ENUNCIADO.md), e o guia dos agentes, em [AGENTS.md](AGENTS.md).

## Como rodar

Pré-requisitos: Linux ou macOS (no Windows, WSL), Node.js LTS (22.13 ou superior), Docker com `docker compose` e Git.

Todos os comandos rodam na raiz do repositório, sem nenhum passo antes.

| Para | Comando |
|---|---|
| Subir | `node scripts/subir.mjs` |
| Derrubar | `node scripts/derrubar.mjs` |
| Derrubar e apagar o banco e os anexos | `node scripts/derrubar.mjs --apagar-dados` |
| Rodar os gates | `node scripts/gates.mjs` |

A subida instala as dependências, cria o Postgres, aplica as migrations e a seed, ativa o hook do Git e inicia a API, o worker e o front. No fim, ela informa o que é daquela cópia:

```
  Front:   http://localhost:<porta>
  API:     http://localhost:<porta>
  Banco:   postgresql://balcao:balcao@127.0.0.1:<porta>/balcao
  Anexos:  <pasta da cópia>/dados/anexos
  Worker:  no ar, IA em modo fake
  Logs:    <pasta da cópia>/.balcao/logs
  Hook:    .githooks/pre-commit, ativo
```

Pode rodar a subida de novo com tudo no ar: ela reinicia os processos com o código atual e mantém portas, banco e anexos.

Para uma segunda cópia ao mesmo tempo, crie a worktree e suba nela:

```bash
git worktree add ../copia-b
cd ../copia-b
node scripts/subir.mjs
```

Testes caixa-preta, com a cópia no ar:

```bash
npm --prefix blackbox ci
API_URL=<endereço da API> npm --prefix blackbox test
```

Logs, testes de integração, IA real e problemas comuns estão em [docs/ambiente.md](docs/ambiente.md).

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Gates

`node scripts/gates.mjs` roda todas as verificações, sem parar na primeira falha, e termina com uma linha por violação, com a regra e o arquivo. Sai com código diferente de zero se houver alguma.

| Regra | Invariante | Ferramenta |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | TypeScript (`tsc`) |
| G2 | Lint sem erro e sem aviso em `api/` e `web/` | ESLint com typescript-eslint |
| G3 | Testes unitários da API passam | Vitest |
| G4 | `api/src/http/` não importa Prisma nem repositório | Verificador próprio |
| G5 | Variável de ambiente só em `api/src/config/` e `web/src/config/` | Verificador próprio |
| G6 | `api/src/services/` não importa Express, multer nem `api/src/http/`, nem por tipo | Verificador próprio |
| G7 | `openai` só em `api/src/integrations/` | Verificador próprio |
| G8 | `web/` não importa arquivo de `api/`, nem por tipo | Verificador próprio |
| G9 | Nenhum import circular | Verificador próprio |
| G10 | Nenhum arquivo, export ou dependência sem uso | knip e verificador próprio |
| G11 | Nenhum endereço fixo (host, porta ou pasta) no código nem no `docker-compose.yml` | Verificador próprio |
| G12 | Só `api/src/repositories/` usa o Prisma | Verificador próprio |
| G13 | Nenhum comentário de supressão nem teste desligado | Verificador próprio |
| G14 | A documentação só cita o que existe | Verificador próprio |
| G15 | Nenhum import nem leitura de ambiente que o verificador não consiga conferir | Verificador próprio |

O verificador próprio lê a árvore sintática com o compilador do TypeScript (`scripts/gates/arquitetura.mjs`), porque os imports só de tipo somem do JavaScript gerado e várias ferramentas não os contam. Ele também segue o nome que chega a um import e o caminho que `process` e `require` fazem pelo código. O que não consegue seguir reprova, pela G15.

### Exemplos de violação das regras próprias

As regras G11 a G15 são deste fork. A motivação de cada uma está em [docs/gates.md](docs/gates.md#as-regras-próprias). Para ver uma delas barrar, aplique o exemplo, rode os gates e desfaça:

```bash
git apply exemplos-de-violacao/G11-endereco-fixo.patch
node scripts/gates.mjs
git apply -R exemplos-de-violacao/G11-endereco-fixo.patch
```

| Regra | Exemplo |
|---|---|
| G11 | `exemplos-de-violacao/G11-endereco-fixo.patch` |
| G12 | `exemplos-de-violacao/G12-prisma-fora-do-repositorio.patch` |
| G13 | `exemplos-de-violacao/G13-supressao.patch` |
| G14 | `exemplos-de-violacao/G14-documento-que-mente.patch` |
| G15 | `exemplos-de-violacao/G15-import-sem-nome.patch` |

### Hook e teste dos gates

O hook `.githooks/pre-commit` roda tipo, lint e as demais regras, menos G3 e G10, sobre o que está no índice do Git. No commit de um merge sem conflito, o Git chama o `.githooks/pre-merge-commit`, que roda as mesmas. A subida ativa os dois.

Os próprios gates são testados de duas formas: o kit do repositório base e uma bateria maior, com as mesmas regras quebradas de outros jeitos:

```bash
bash kit-gates/verificar.sh . "node scripts/gates.mjs"
node scripts/testar-gates.mjs
```

A disputa de portas entre cópias tem um teste próprio, com subidas de verdade em cópias temporárias (precisa do Docker):

```bash
node scripts/testar-portas.mjs
```

## Decisões

### Como as cópias foram isoladas

- **Identidade pelo caminho.** Um hash do caminho da cópia no disco dá nome ao projeto do Compose e marca os processos. O nome da pasta não basta: dois clones podem ter o mesmo.
- **Um Postgres por cópia**, com volume próprio e porta escolhida pelo Docker. Custa um contêiner a mais que uma base por cópia no mesmo servidor, mas derrubar uma cópia não depende de saber se outra ainda usa o servidor.
- **API, worker e front como processos na máquina**, e não em contêiner. Os gates e o hook já exigem as dependências instaladas fora do Docker, e os anexos ficam numa pasta comum, dentro da cópia.
- **Sem valor padrão para o que é da cópia.** Porta, banco, pasta de anexos e origem do CORS são obrigatórios na configuração, e o front não sobe sem o endereço da API. Um valor padrão faria duas cópias dividirem recurso em silêncio.
- **Portas reservadas durante a subida.** Dois caminhos podem preferir o mesmo par. A subida reserva o seu numa porta de trava, que o sistema solta sozinho se o processo morrer, e só termina quando a API e o front desta cópia dizem que estão escutando. O detalhe está em [docs/ambiente.md](docs/ambiente.md#como-duas-cópias-não-ficam-com-as-mesmas-portas).
- **Derrubada pela marca do processo**, nunca pela porta.
- **Seed com identificador fixo nos chamados** e `upsert` nas contas, para rodar quantas vezes for preciso.

### Como as violações foram corrigidas

- **G4 e G12:** as rotas recebem serviços prontos, montados em `api/src/composition.ts`. Saúde, estatísticas, sugestão e triagem ganharam serviço, e as consultas foram para os repositórios.
- **G6:** os serviços lançam `DomainError`, com um código, e só `api/src/http/errors.ts` sabe o status de cada um. O serviço de anexos recebe usuário e arquivo, em vez da requisição do Express.
- **G5 e G11:** a configuração é lida num lugar por pacote e chega aos serviços pelo construtor. Os testes unitários seguem sem ambiente.
- **G7:** a sugestão com a OpenAI saiu da rota. Os dois textos de prompt viraram um, o que a rota já usava.
- **G8:** o front declara os próprios tipos, em `web/src/domain/` e `web/src/api/`.
- **G9:** a referência do chamado, que unia dois serviços em ciclo, foi para o domínio.
- **G10:** saíram `lodash`, `axios`, o cálculo de SLA que ninguém chamava e os exports sem uso.
- **G2:** todo `any` virou tipo, inclusive nos testes.

O comportamento da API não mudou. Além da caixa-preta, 93 respostas do código original foram comparadas com as do refatorado, com status, cabeçalhos e corpo, inclusive nos casos de erro.

### O que mudou na documentação para agentes

O `CLAUDE.md` tinha 114 linhas, citava pastas e comando que não existiam, mandava usar `any` e encerrar com `kill -9` o processo de uma porta. Agora ele só aponta para o `AGENTS.md`, um índice de menos de 60 linhas com comandos, contas, camadas e o caminho para o detalhe em `docs/`. A regra G14 impede que esses documentos voltem a citar o que não existe.

## Registro de incidentes

Os erros que os agentes cometeram neste trabalho, e a mudança no harness que impede cada um, estão em [docs/incidentes.md](docs/incidentes.md).
