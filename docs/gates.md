# Gates

`node scripts/gates.mjs` roda todas as verificações em paralelo, não para na primeira falha e termina com uma linha por violação. Não precisa de banco nem do ambiente no ar, só das dependências que a subida instala. Ferramenta que não roda conta como violação.

A linha traz a regra, o arquivo, a posição, quando a ferramenta informa, e o detalhe. Três erros no mesmo arquivo dão três linhas, na ordem das regras, dos arquivos e das linhas. Na dependência sem uso, o nome dela vem logo depois do `package.json`:

```
G2 api/src/services/<arquivo>.ts - linha 2: 'primeiro' is assigned a value but never used. (@typescript-eslint/no-unused-vars)
G10 api/package.json <dependência> - linha 24: dependência sem uso
```

| Regra | O que barra | Ferramenta |
|---|---|---|
| G1 | Erro de tipo em `api/` e `web/` | `tsc`, um projeto por pacote e o `api/tsconfig.vitest.json` para as configurações do Vitest |
| G2 | Erro ou aviso de lint em `api/`, `web/` e `scripts/`, com variável, parâmetro ou import sem uso e `any` explícito | ESLint, em `eslint.config.mjs` |
| G3 | Teste unitário da API falhando | Vitest, com o relator `scripts/gates/relator-vitest.mjs` |
| G4 | `api/src/http/` importando Prisma ou repositório | Verificador próprio |
| G5 | `process.env` ou `import.meta.env` fora da pasta `config` | Verificador próprio |
| G6 | Serviço que conhece Express, multer ou `api/src/http/` | Verificador próprio |
| G7 | `openai` fora de `api/src/integrations/` | Verificador próprio |
| G8 | `web/` importando arquivo de `api/` | Verificador próprio |
| G9 | Import circular | Verificador próprio |
| G10 | Arquivo, export ou dependência sem uso, inclusive export em arquivo de teste | knip, em `api/knip.json` e `web/knip.json` |
| G11 | Endereço fixo no código ou no `docker-compose.yml` | Verificador próprio |
| G12 | Prisma fora de `api/src/repositories/` | Verificador próprio |
| G13 | Supressão de gate e teste desligado | Verificador próprio |
| G14 | Documentação que cita o que não existe | Verificador próprio |

O verificador próprio (`scripts/gates/arquitetura.mjs`) lê a árvore sintática de cada arquivo com o compilador do TypeScript. Assim ele conta toda forma de importar, inclusive as que somem do JavaScript gerado: `import type`, `import('x').Tipo`, `export from`, `require` e `import()`.

Quando o destino do import ou a chave lida não está escrito ali mesmo, `scripts/gates/simbolos.mjs` segue o nome pelo símbolo que o TypeScript dá a ele: constante, apelido, desestruturação, chave computada e valor vindo de outro arquivo. Por isso `const { ['env']: v } = process` e `import(pacote)`, com `pacote` valendo `'openai'`, contam, e uma variável local chamada `process` não conta. Um `import()` cujo destino só se conhece em execução não é acusado.

Só ficam fora da análise `node_modules` e a saída dos builds, `api/dist/` e `web/dist/`. Uma pasta `dist` dentro de `src` é código como outro qualquer.

## As regras próprias

**G11, sem endereço fixo.** O Balcão tinha `localhost:4000` em três arquivos do front, `localhost:5173` no CORS e `/tmp/balcao/uploads` como valor padrão. Com duas cópias no ar, o front da segunda falava com a API da primeira, sem erro nenhum. A regra vale também para `config/`: um valor padrão ali esconde a variável que faltou.

**G12, Prisma só no repositório.** A G4 protege a camada HTTP, mas o worker criava um cliente próprio e gravava direto no banco. A consulta da triagem ficava fora dos repositórios e sem teste.

**G13, nada escondido.** O `CLAUDE.md` antigo mandava usar `any` "para não travar a entrega". Barrado o `any`, o próximo atalho é o comentário de supressão, o teste com `skip` ou a tag que faz o knip ignorar o export.

**G14, a documentação não mente.** O `CLAUDE.md` antigo citava pastas que não existiam (`controllers`, `store`, `tests`) e um script de migrate que ninguém criou. A regra confere caminhos, scripts npm e links dos documentos, o limite de 60 linhas do `AGENTS.md` e os commits de `docs/incidentes.md`.

Cada uma tem um exemplo em `exemplos-de-violacao/`:

```bash
git apply exemplos-de-violacao/G11-endereco-fixo.patch
node scripts/gates.mjs
git apply -R exemplos-de-violacao/G11-endereco-fixo.patch
```

## O hook

`.githooks/pre-commit` roda, a cada commit, todas as regras menos G3 (testes) e G10 (código sem uso). As duas ficam para o comando completo, para permitir um commit parcial. A subida ativa o hook com `git config core.hooksPath .githooks`.

Ele confere o conteúdo do índice, não o da pasta: erro que entrou com `git add` e foi corrigido só no disco continua barrado.

## Testar os próprios gates

Uma opção errada desliga uma regra sem aviso. Depois de mexer em `scripts/gates.mjs`, `scripts/gates/`, `eslint.config.mjs`, `tsconfig.json`, `knip.json` ou `.gitignore`, rode os dois:

```bash
node scripts/testar-gates.mjs
bash kit-gates/verificar.sh . "node scripts/gates.mjs"
```

O primeiro planta as violações de `scripts/gates/casos.mjs` numa árvore à parte, sem tocar na sua pasta. O segundo é o kit do repositório base e exige `git status` limpo. Achou uma violação que passa? Acrescente o caso antes de corrigir a regra.
