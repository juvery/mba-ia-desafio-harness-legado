// Violações escritas de várias formas, para provar que cada gate reconhece a regra e não só o exemplo do kit.
// `cita` é o que precisa estar na linha da regra; `passa` marca código legítimo que o gate não pode acusar.
// `espera` cobra a lista inteira: quantas linhas de cada regra e arquivo, o que elas dizem, e nenhuma outra.
// `confere` faz a própria verificação e devolve os problemas que achou.
import { lerDiagnosticos, unirDiagnosticos } from './diagnosticos.mjs'
import { conferirProgramas } from './programas.mjs'

const servico = 'api/src/services/caso.ts'
const rota = 'api/src/http/caso.ts'
const front = 'web/src/caso.ts'
const um = (regra, nome, arquivo, codigo) => ({ regra, nome, arquivos: { [arquivo]: codigo }, cita: arquivo })
const passa = (regra, nome, arquivo, codigo) => ({ ...um(regra, nome, arquivo, codigo), passa: true })

// Um teste que usa o serviço do caso: sem órfão, a G10 não mascara a regra que está sendo testada.
const teste = 'api/src/services/caso.test.ts'
const testeQueUsa = "import { expect, it } from 'vitest'\nimport { f } from './caso'\nit('usa', () => expect(typeof f).toBe('function'))\n"
const testeCom = (codigo) => `import { expect, it } from 'vitest'\n${codigo}it('soma', () => expect(1 + 1).toBe(2))\n`
const erroDeTipo = "\nconst tempo: number = 'lento'\nvoid tempo\n"

// Valor que chega por caminho indireto: a lista de G5, G6, G7 e G15 tem de ser exatamente a de `diz`, com a regra em cada trecho.
const TRES = 'G5,G6,G7'
const COM_DUVIDA = `${TRES},G15`
const indireto = (nome, codigo, diz, extras = {}) => ({
  regra: diz[0].split(' ')[0],
  so: COM_DUVIDA,
  nome,
  arquivos: { [servico]: codigo, ...extras },
  espera: COM_DUVIDA.split(',').map((regra) => ({ regra, cita: servico, diz: diz.filter((d) => d.startsWith(`${regra} `)).map((d) => d.slice(regra.length + 1)) })).filter((e) => e.diz.length > 0),
})
const legitimo = (nome, codigo, extras = {}) => ({ regra: 'G5', so: COM_DUVIDA, nome, passa: true, arquivos: { [servico]: codigo, ...extras } })
// Nada aqui prova uma violação de G5, G6 ou G7, mas também não dá para saber o que o import carrega: quem reprova é a G15.
const semProva = (nome, codigo) => ({ ...legitimo(nome, codigo), so: TRES })
/** Só a G15 acusa, nas linhas dadas. Com texto, a linha também tem de dizer isso. */
const duvida = (nome, arquivo, codigo, ...linhas) => ({ regra: 'G15', so: COM_DUVIDA, nome, arquivos: { [arquivo]: codigo }, espera: [{ regra: 'G15', cita: arquivo, diz: linhas.map((l) => (typeof l === 'number' ? `linha ${l}:` : `linha ${l}`)) }] })
const SEM_NOME = 'não dá para saber que módulo isto carrega: escreva o nome'
const COM_AS = 'não dá para saber que módulo isto carrega: o nome passa por um `as`'
// Arquivos de onde o serviço do caso tira valores.
const fontes = 'api/src/services/caso-fontes.ts'
const comTudo = { [fontes]: "export const sistema = process\nexport const http: string = 'express'\nexport const ia: string = 'openai'\n" }
const carregaTudo = 'export const f = async () => [sistema.env.NODE_ENV, await import(http), await import(ia)]\n'
const naConfiguracaoDoVitest = { 'api/vitest.config.mts': "\nimport './src/services/duplo'\n" }
const duplo = 'api/src/services/duplo.ts'
// Funções de um parser, que se chamam umas às outras e mexem no mesmo estado. O verificador não pode percorrer cada caminho.
const analisador = `const estado: Record<string, unknown> = {}\nconst pilha: unknown[] = []\n${Array.from({ length: 100 }, (_, i) => {
  const chamar = (passo) => `f${(i * passo + passo) % 100}(x)`
  return `function f${i}(x: string[]): unknown {\n  estado[x[0]] = ${chamar(7)}\n  pilha.push(${chamar(3)}, estado[x[1]])\n  return x.length > 1 ? { ...(${chamar(5)} as object), a: pilha[x.length] } : ${chamar(11)}\n}\n`
}).join('')}export const f = () => f0([])\n`

export const CASOS = [
  um('G1', 'argumento errado', servico, "export const n = Math.max('1')\n"),
  um('G1', 'módulo que não existe', servico, "import { x } from './nao-existe'\nexport const y = x\n"),
  um('G1', 'propriedade que falta, em tsx', 'web/src/caso.tsx', 'const P = (p: { nome: string }) => <b>{p.nome}</b>\nexport const x = <P />\n'),
  um('G1', 'retorno undefined em config', 'api/src/config/caso.ts', 'export function f(a: number): number {\n  if (a) return 1\n}\n'),
  um('G1', 'declaração .d.ts com tipo inexistente', 'api/src/domain/caso.d.ts', 'export declare const x: TipoQueNaoExiste\n'),

  { regra: 'G1', nome: 'configuração do Vitest', acrescenta: { 'api/vitest.config.mts': erroDeTipo }, espera: [{ regra: 'G1', cita: 'api/vitest.config.mts', diz: ['TS2322'] }] },
  { regra: 'G1', nome: 'configuração do Vitest de integração', acrescenta: { 'api/vitest.integration.config.mts': erroDeTipo }, espera: [{ regra: 'G1', cita: 'api/vitest.integration.config.mts', diz: ['TS2322'] }] },
  um('G1', 'opção errada na configuração do Vitest', 'api/vitest.config.mts', "import { defineConfig } from 'vitest/config'\nexport default defineConfig({ test: { include: 123 } })\n"),
  { regra: 'G1', nome: 'dois erros no mesmo arquivo', arquivos: { [servico]: "export const a: number = 'x'\nexport const b: string = 1\n" }, espera: [{ regra: 'G1', cita: servico, diz: ['linha 1: TS2322', 'linha 2: TS2322'] }] },
  um('G1', 'subpasta dist de fonte', 'api/src/services/dist/caso.ts', "export const n: number = 'a'\n"),

  { regra: 'G1', nome: 'o mesmo erro em dois projetos conta uma vez', arquivos: { [duplo]: "export const n: number = 'x'\n" }, acrescenta: naConfiguracaoDoVitest, espera: [{ regra: 'G1', cita: duplo, diz: ['linha 1: TS2322'] }] },
  { regra: 'G1', so: 'G1,G10', nome: 'erro em dois projetos e export sem uso', arquivos: { [duplo]: "export const n: number = 'x'\n" }, acrescenta: naConfiguracaoDoVitest, espera: [{ regra: 'G1', cita: duplo, diz: ['TS2322'] }, { regra: 'G10', cita: duplo, diz: ['export sem uso: n'] }] },
  { regra: 'G1', nome: 'dois erros iguais na mesma linha, em dois projetos', arquivos: { [duplo]: "export const a: number = 'x', b: number = 'x'\n" }, acrescenta: naConfiguracaoDoVitest, espera: [{ regra: 'G1', cita: duplo, diz: ['(coluna 14)', '(coluna 31)'] }] },
  { regra: 'G1', nome: 'o mesmo erro em dois arquivos', arquivos: { [duplo]: "export const n: number = 'x'\n", [servico]: "export const n: number = 'x'\n" }, acrescenta: naConfiguracaoDoVitest, espera: [{ regra: 'G1', cita: duplo, diz: ['TS2322'] }, { regra: 'G1', cita: servico, diz: ['TS2322'] }] },
  {
    regra: 'G1',
    nome: 'união de projetos: só o diagnóstico idêntico é repetido',
    confere() {
      const erro = (posicao, texto) => `src/a.ts(${posicao}): error ${texto}`
      const comum = erro('1,1', 'TS1: igual\n  detalhe um')
      const unidos = unirDiagnosticos([[comum, comum, erro('1,1', 'TS2: igual')], [comum, erro('1,1', 'TS1: igual\n  detalhe dois'), erro('1,2', 'TS1: igual')]].map((erros) => lerDiagnosticos(erros.join('\n')).diagnosticos))
      const achados = unidos.map((d) => `${d.coluna} ${d.mensagem}`).sort().join('|')
      return achados === ['1 TS1: igual\n  detalhe um', '1 TS1: igual\n  detalhe um', '1 TS1: igual\n  detalhe dois', '1 TS2: igual', '2 TS1: igual'].sort().join('|') ? [] : [achados]
    },
  },

  um('G2', 'as any', servico, 'export const f = (v: unknown) => (v as any).nome\n'),
  um('G2', 'any em genérico', front, 'export const lista: Array<Record<string, any>> = []\n'),
  um('G2', 'parâmetro sem uso', servico, 'export const f = (a: number, b: number) => b\n'),
  um('G2', 'catch sem uso', servico, "export function f() {\n  try {\n    return JSON.parse('1')\n  } catch (e) {\n    return null\n  }\n}\n"),
  um('G2', 'desestruturação sem uso', servico, 'export function f(o: { a: number; b: number }) {\n  const { a, ...resto } = o\n  return resto\n}\n'),
  um('G2', 'import de tipo sem uso', servico, "import type { Ticket } from '../domain/ticket'\nexport const x = 1\n"),
  um('G2', 'função sem uso, em tsx', 'web/src/caso.tsx', 'function Sobra() {\n  return null\n}\nexport const x = 1\n'),
  um('G2', 'supressão não desliga a regra', servico, '/* eslint' + '-disable */\nexport const f = (v: any) => v\n'),
  um('G2', 'arquivo .mts', 'api/src/services/caso.mts', 'const sobra = 1\nexport const x = 2\n'),
  um('G2', 'Date.now() em script do harness', 'scripts/caso.mjs', 'export const agora = Date.now()\n'),
  um('G2', 'subpasta dist de fonte', 'web/src/utils/dist/caso.ts', 'const sobra = 1\nexport const x = 2\n'),
  {
    regra: 'G2',
    so: 'G2,G10',
    nome: 'três violações e um arquivo sem uso, uma linha para cada',
    arquivos: { [servico]: 'export function f(valor: any) {\n  const primeiro = 1\n  const segundo = 2\n  return valor\n}\n' },
    espera: [
      { regra: 'G2', cita: servico, diz: ['linha 1: Unexpected any', "linha 2: 'primeiro'", "linha 3: 'segundo'"] },
      { regra: 'G10', cita: servico, diz: ['arquivo sem uso'] },
    ],
  },
  {
    regra: 'G2',
    nome: 'só as linhas da regra pedida em --so',
    arquivos: { [servico]: 'export function f(valor: any) {\n  const primeiro = 1\n  const segundo = 2\n  return valor\n}\n' },
    espera: [{ regra: 'G2', cita: servico, diz: ['linha 1:', 'linha 2:', 'linha 3:'] }],
  },
  passa('G2', 'parâmetro obrigatório com _', servico, 'export const f = (_a: number, b: number) => b\n'),

  um('G3', 'asserção falha', 'api/src/domain/caso.test.ts', "import { expect, it } from 'vitest'\nit('x', () => expect([1]).toContain(2))\n"),
  um('G3', 'erro ao carregar', 'api/src/http/caso.test.ts', "import { it } from 'vitest'\nit('x', () => {})\nthrow new Error('ao carregar')\n"),
  um('G3', 'beforeAll falha', 'api/src/config/caso.test.ts', "import { beforeAll, describe, it } from 'vitest'\ndescribe('d', () => {\n  beforeAll(() => {\n    throw new Error('x')\n  })\n  it('x', () => {})\n})\n"),
  um('G3', 'promessa rejeitada solta', 'api/src/services/caso.test.ts', "import { it } from 'vitest'\nit('x', async () => {\n  void Promise.reject(new Error('solta'))\n  await new Promise((r) => setTimeout(r, 20))\n})\n"),
  um('G3', 'arquivo sem teste', 'api/src/services/caso.test.ts', 'export {}\n'),
  um('G3', 'it.only', 'api/src/services/caso.test.ts', "import { it } from 'vitest'\nit.only('x', () => {})\n"),

  um('G3', 'subpasta dist de fonte', 'api/src/services/dist/caso.test.ts', "import { expect, it } from 'vitest'\nit('x', () => expect(1).toBe(2))\n"),
  { regra: 'G3', nome: 'dois testes falhando no mesmo arquivo', arquivos: { [teste]: "import { expect, it } from 'vitest'\nit('um', () => expect(1).toBe(2))\nit('dois', () => expect(1).toBe(3))\n" }, espera: [{ regra: 'G3', cita: teste, diz: ['falhou: um', 'falhou: dois'] }] },

  { regra: 'G3', nome: 'teste desligado pelas opções', arquivos: { [teste]: testeCom("it('parado', { skip: true }, () => expect(1).toBe(2))\n") }, espera: [{ regra: 'G3', cita: teste, diz: ['não rodou: parado'] }] },
  { regra: 'G3', nome: 'teste desligado durante a execução', arquivos: { [teste]: testeCom("it('parado', ({ skip }) => skip())\n") }, espera: [{ regra: 'G3', cita: teste, diz: ['não rodou: parado'] }] },

  um('G4', 'import de tipo do Prisma', rota, "import type { User } from '@prisma/client'\nexport type U = User\n"),
  um('G4', 'type dentro das chaves', rota, "import { type UserRepository } from '../repositories/user-repository'\nexport type U = UserRepository\n"),
  um('G4', 'import() dinâmico', rota, "export const f = () => import('../repositories/prisma')\n"),
  um('G4', "import('x').Tipo", rota, "export type U = import('../repositories/user-repository').UserRepository\n"),
  um('G4', 'export from', rota, "export { prisma } from '../repositories/prisma'\n"),
  um('G4', 'export * from, em subpasta', 'api/src/http/a/b/caso.ts', "export * from '../../../repositories/prisma'\n"),
  um('G4', 'só efeito colateral', rota, "import '../repositories/prisma'\nexport const x = 1\n"),
  um('G4', 'require', rota, "export const { PrismaClient } = require('@prisma/client')\n"),
  um('G4', 'import = require', rota, "import repo = require('../repositories/prisma')\nexport const x = repo.prisma\n"),
  um('G4', 'subcaminho do pacote', rota, "import { PrismaClient } from '@prisma/client/edge'\nexport const x = PrismaClient\n"),
  um('G4', 'extensão .js e volta pela raiz', rota, "import { prisma } from '../../src/repositories/prisma.js'\nexport const x = prisma\n"),
  um('G4', 'teste da camada HTTP', 'api/src/http/caso.test.ts', "import { it } from 'vitest'\nimport { prisma } from '../repositories/prisma'\nit('x', () => void prisma)\n"),
  passa('G4', 'nome parecido fora da pasta', rota, "import { services } from '../composition'\nexport const x = services\n// import '../repositories/prisma'\n"),

  um('G5', 'colchetes', servico, "export const x = process['env']['PORT']\n"),
  um('G5', 'desestruturação', servico, 'const { env } = process\nexport const x = env.PORT\n'),
  um('G5', 'globalThis', servico, 'export const x = globalThis.process.env.PORT\n'),
  um('G5', 'import de node:process', servico, "import { env } from 'node:process'\nexport const x = env.PORT\n"),
  um('G5', 'import padrão de process', servico, "import proc from 'process'\nexport const x = proc.env.PORT\n"),
  um('G5', 'apelido', servico, 'const p = process\nexport const x = p.env.PORT\n'),
  um('G5', 'encadeamento opcional, em http', rota, 'export const x = process?.env?.PORT\n'),
  um('G5', 'desestruturação no front', front, 'const { env } = import.meta\nexport const x = env.MODE\n'),
  um('G5', 'colchetes no front, em tsx', 'web/src/pages/caso.tsx', "export const x = <b>{import.meta['env'].MODE}</b>\n"),
  um('G5', 'pasta config que não é a da regra', 'api/src/services/config/caso.ts', 'export const x = process.env.PORT\n'),
  passa('G5', 'config', 'api/src/config/caso.ts', 'export const x = process.env.PORT\n'),
  passa('G5', 'comentário, texto e outro env', servico, "// process.env\nexport const x = 'process.env'\nexport const y = { env: 1 }.env\nexport const z = process.pid\n"),

  um('G5', 'chave computada na desestruturação', servico, "const { ['env']: vars } = process\nexport const x = vars.PORT\n"),
  um('G5', 'chave com as const', servico, "export const x = process['env' as const].PORT\n"),
  um('G5', 'chave numa constante', servico, "const chave = 'env'\nexport const x = process[chave].PORT\n"),
  um('G5', 'chave montada por partes', servico, "const inicio = 'en'\nexport const x = process[`${inicio}v`].PORT\n"),
  um('G5', 'import() de node:process', servico, "export const f = async () => {\n  const { env } = await import('node:process')\n  return env.PORT\n}\n"),
  um('G5', 'import() com then', servico, "export const f = () => import('node:process').then(({ env }) => env.PORT)\n"),
  um('G5', 'require de process', servico, "export const x = require('process').env.PORT\n"),
  um('G5', 'desestruturação em dois níveis', servico, 'const { process: { env } } = globalThis\nexport const x = env.PORT\n'),
  um('G5', 'atribuição com desestruturação', servico, 'let vars\n;({ env: vars } = process)\nexport const x = vars\n'),
  um('G5', 'apelido atribuído depois', servico, 'let p\nexport const f = () => p.env.PORT\np = process\n'),
  { regra: 'G5', nome: 'apelido vindo de outro arquivo', arquivos: { 'api/src/domain/caso-p.ts': 'export const p = process\n', [servico]: "import { p } from '../domain/caso-p'\nexport const x = p.env.PORT\n" }, cita: servico },
  um('G5', 'reexporta de node:process', servico, "export { env } from 'node:process'\n"),
  um('G5', 'process redeclarado só no tipo', servico, 'declare const process: { env: Record<string, string> }\nexport const x = process.env.PORT\n'),
  um('G5', 'chave computada no front', front, "const { ['env']: vars } = import.meta\nexport const x = vars.MODE\n"),
  um('G5', 'apelido de import.meta no front', front, 'const meta = import.meta\nexport const x = meta.env.MODE\n'),
  um('G5', 'subpasta dist da API', 'api/src/services/dist/caso.ts', 'export const x = process.env.AI_MODE\n'),
  um('G5', 'subpasta dist do front', 'web/src/utils/dist/caso.ts', 'export const x = import.meta.env.MODE\n'),
  { regra: 'G5', nome: 'duas leituras no mesmo arquivo', arquivos: { [servico]: 'export const a = process.env.A\nexport const b = process.env.B\n' }, espera: [{ regra: 'G5', cita: servico, diz: ['linha 1:', 'linha 2:'] }] },
  {
    regra: 'G5',
    so: 'G5,G6,G7',
    nome: 'três regras no mesmo arquivo, por chave e por constante',
    arquivos: { [servico]: "const { ['env']: vars } = process\nconst http = 'express'\nconst ia = 'openai'\nexport const f = async () => [vars.NODE_ENV, await import(http), await import(ia)]\n", [teste]: testeQueUsa },
    espera: [
      { regra: 'G5', cita: servico, diz: ['linha 1:'] },
      { regra: 'G6', cita: servico, diz: ['"express"'] },
      { regra: 'G7', cita: servico, diz: ['"openai"'] },
    ],
  },
  passa('G5', 'process local, de outra coisa', servico, 'export function f(process: { env: string }) {\n  return process.env\n}\nexport const g = () => {\n  const process = { env: 1 }\n  const { env } = process\n  return env + process.env\n}\n'),
  passa('G5', 'chave desconhecida, objeto comum e ciclo de constantes', servico, "const outro = { process: { env: 1 }, ['env']: 2 }\nexport const x = outro.process.env + outro['env']\nexport const f = (k: 'pid') => process[k]\nvar a = b\nvar b = a\nexport const y = process[a]\n"),
  passa('G5', 'chave computada em config', 'web/src/config/caso.ts', "const { ['env']: vars } = import.meta\nexport const x = vars.MODE\n"),

  indireto('mapa de pacotes e process por propriedade, as três regras', "const pacotes = { http: 'express', ia: 'openai' } as const\nconst chaveHttp = 'http'\nconst chaveIa = 'ia'\nconst { sistema } = { sistema: process }\nexport async function f() {\n  return [sistema.env.NODE_ENV, await import(pacotes[chaveHttp]), await import(pacotes[chaveIa])]\n}\n", ['G5 linha 6:', 'G6 "express"', 'G7 "openai"']),
  indireto('chave que pode ser uma de duas', "const p = { a: 'express', b: 'openai' } as const\nexport const f = (x: boolean) => import(p[x ? 'a' : 'b'])\n", ['G6 "express"', 'G7 "openai"']),
  indireto('os dois imports usam o mesmo mapa', "const p = { ...{ ia: 'openai' } }\nexport const f = () => import(p.ia)\nexport const g = () => import(p['ia'])\n", ['G7 linha 2:', 'G7 linha 3:']),
  indireto('lista de pacotes', "const p = ['zod', 'express']\nconst [, q] = p\nexport const f = () => import(p[1])\nexport const g = () => import(q)\n", ['G6 linha 3:', 'G6 linha 4:']),
  indireto('objeto congelado', "const p = Object.freeze({ http: 'express' })\nexport const f = () => import(p.http)\n", ['G6 "express"']),
  indireto('constante estática de classe e enum', "class P {\n  static readonly http = 'express'\n}\nenum Q {\n  ia = 'openai',\n}\nexport const f = () => [import(P.http), import(Q.ia)]\n", ['G6 "express"', 'G7 "openai"']),
  indireto('função que devolve o nome do pacote', "const nome = () => 'openai'\nexport const f = () => import(nome())\n", ['G7 "openai"']),
  indireto('nome do pacote passado a uma função', "const carregar = (nome: string) => import(nome)\nexport const f = () => carregar('openai')\n", ['G7 "openai"']),
  indireto('desestruturação com outro nome', 'const caixa = { sistema: process }\nconst { sistema: runtime } = caixa\nexport const x = runtime.env.PORT\n', ['G5 linha 3:']),
  indireto('desestruturação aninhada e chave computada', "const chave = 'dentro'\nconst { fora: { [chave]: s } } = { fora: { dentro: process } }\nexport const x = s.env.PORT\n", ['G5 linha 3:']),
  indireto('env desestruturado de uma propriedade', 'const { s: { env } } = { s: process }\nexport const x = env.PORT\n', ['G5 linha 1:']),
  indireto('process numa propriedade, por chave', "const o = { s: process }\nconst k = 's'\nexport const x = o[k].env.PORT\n", ['G5 linha 3:']),
  indireto('função que devolve process', 'function pegar() {\n  return process\n}\nexport const x = pegar().env.PORT\n', ['G5 linha 4:']),
  indireto('process passado a uma função', 'const ler = (p: NodeJS.Process) => p.env.PORT\nexport const x = ler(process)\n', ['G5 linha 1:']),
  indireto('Reflect.get', "export const x = Reflect.get(process, 'env')\n", ['G5 linha 1:']),
  indireto('createRequire com outro nome', "import { createRequire as criar } from 'node:module'\nconst carregar = criar(__filename)\nexport const x = carregar('openai')\n", ['G7 "openai"']),
  indireto('createRequire por namespace', "import * as modulo from 'module'\nexport const x = modulo.createRequire(__filename)('openai')\n", ['G7 "openai"']),
  indireto('createRequire por import()', "export const f = async () => {\n  const { createRequire } = await import('node:module')\n  return createRequire(__filename)('openai')\n}\n", ['G7 "openai"']),
  indireto('createRequire por require', "const { createRequire } = require('module')\nexport const x = createRequire(__filename)('openai')\n", ['G7 "openai"']),
  legitimo('chave com nome de pacote proibido', "const pacotes = { express: 'zod' } as const\nconst chave = 'express'\nexport const f = () => import(pacotes[chave])\n"),
  legitimo('createRequire que é outra função', "const createRequire = () => (nome: string) => nome\nconst r = createRequire()\nconst o = { createRequire }\nexport const x = [r('openai'), o.createRequire()('openai')]\n"),
  legitimo('mesmo nome em outro escopo', "export const f = () => {\n  const o = { s: process }\n  return o.s.pid\n}\nexport const g = () => {\n  const o = { s: { env: 1 } }\n  return o.s.env\n}\n"),
  legitimo('propriedade vizinha da proibida', "const o = { s: process, t: { env: 1 }, ia: 'openai', z: 'zod' }\nexport const x = [o.t.env, o.s.pid]\nexport const f = () => import(o.z)\n"),
  legitimo('constantes em ciclo pelos colchetes', "const o = { x: 'env' }\nconst a: string = o[b as 'x']\nconst b: string = o[a as 'x']\nexport const y = process[a as 'pid']\n"),
  semProva('funções em ciclo', "const a = (n: number): string => (n ? b(n) : a(n))\nconst b = (n: number): string => a(n)\nexport const f = () => import(a(1))\n"),
  semProva('muitas funções que se chamam, sem travar', `${Array.from({ length: 14 }, (_, i) => `const f${i} = (x: number): string => (x ? ${Array.from({ length: 14 }, (_, j) => `f${j}(x)`).join(' || ')} : '')\n`).join('')}export const f = () => import(f0(1))\n`),
  indireto('valor achado antes do teto de passos', "const a = (n: number): string => (n ? 'openai' : b(n))\nconst b = (n: number): string => (n ? a(n) : b(n))\nexport const f = () => import(b(1))\n", ['G7 "openai"']),
  legitimo('integração chamada com o nome do pacote', "import { carregar } from '../integrations/caso'\nexport const f = () => carregar('openai')\n", { 'api/src/integrations/caso.ts': 'export const carregar = (nome: string) => import(nome)\n' }),

  indireto('import * desestruturado', `import * as fontes from './caso-fontes'\nconst { sistema, http, ia } = fontes\n${carregaTudo}`, ['G5 linha 3:', 'G6 "express"', 'G7 "openai"'], comTudo),
  indireto('os mesmos nomes importados um a um', `import { sistema, http, ia } from './caso-fontes'\n${carregaTudo}`, ['G5 linha 2:', 'G6 "express"', 'G7 "openai"'], comTudo),
  indireto('import * com apelido, chave calculada e objeto de dentro', "import * as fontes from './caso-fontes'\nconst n = fontes\nconst k = 'ia'\nconst { [k]: pacote, mapa: { web } } = n\nexport const f = () => [import(pacote), import(web)]\n", ['G6 "express"', 'G7 "openai"'], { [fontes]: "const nome: string = 'express'\nexport const ia: string = 'openai'\nexport const mapa = { web: nome }\n" }),
  legitimo('import * com pacote permitido e outro env', "import * as fontes from './caso-fontes'\nconst { web, fila } = fontes\nexport const f = async () => [await import(web), fila.env, fontes.fila.env]\n", { [fontes]: "export const web: string = 'zod'\nexport const fila = { env: 1 }\n" }),
  { regra: 'G5', so: 'G5,G15', nome: 'import * desestruturado no front', arquivos: { [front]: "import * as fontes from './caso-fontes'\nconst { meta } = fontes\nexport const x = meta.env.MODE\n", 'web/src/caso-fontes.ts': 'export const meta = import.meta\n' }, espera: [{ regra: 'G5', cita: front, diz: ['linha 3:'] }] },
  indireto('arquivo do projeto carregado por import()', "export async function f() {\n  const { ia } = await import('./caso-fontes')\n  return import(ia)\n}\n", ['G7 "openai"'], comTudo),
  indireto('process exportado por padrão', "import sistema from './caso-fontes'\nexport const x = sistema.env.PORT\n", ['G5 linha 2:'], { [fontes]: 'export default process\n' }),

  indireto('atribuição por desestruturação depois da declaração', "export async function f() {\n  let sistema: NodeJS.Process, http: string, ia: string\n  const origem = { sistema: process, http: 'express', ia: 'openai' }\n  if (Object.keys(origem).length) {\n    ;({ sistema, http, ia } = origem)\n  } else {\n    throw new Error('sem configuração')\n  }\n  return [sistema.env.NODE_ENV, await import(http), await import(ia)]\n}\n", ['G5 linha 9:', 'G6 "express"', 'G7 "openai"']),
  indireto('atribuição por desestruturação com outro nome, valor padrão e lista', "let a: string, b: string, c: string\n;({ x: a, y: { z: b = 'openai' } } = { x: 'express', y: {} } as { x: string; y: { z?: string } })\n;[c] = ['multer']\nexport const f = () => [import(a), import(b), import(c)]\n", ['G6 "express"', 'G6 "multer"', 'G7 "openai"']),
  legitimo('atribuição por desestruturação com nome igual em outro escopo e vizinha proibida', "export const g = () => {\n  let web = ''\n  ;({ web } = { web: 'express' })\n  return web\n}\nexport const f = () => {\n  let web = ''\n  ;({ web } = { web: 'zod', ia: 'openai' })\n  return import(web)\n}\n"),

  legitimo('valor trocado pela definição seguinte', "const base = { http: 'express' } as const\nconst pacotes = { ...base, http: 'zod' } as const\nconst chave = 'http'\nexport const f = () => import(pacotes[chave])\n"),
  legitimo('valor trocado em dois níveis, e por undefined', "const a = { http: 'express', ia: 'openai' }\nconst b = { ...a, ia: 'zod' }\nconst c = { ...b, http: 'zod', fila: undefined }\nexport const f = () => [import(c.http), import(c.ia), import(c.fila ?? 'zod')]\n"),
  indireto('a definição final é a proibida', "const base = { p: 'zod' }\nconst final = { ...base, p: 'express' }\nexport const f = () => import(final.p)\n", ['G6 "express"']),
  indireto('cópia que pode trocar o valor', "export const f = (x: boolean) => import({ p: 'zod', ...(x ? { p: 'openai' } : {}) }.p)\n", ['G7 "openai"']),
  indireto('cópia desconhecida mantém o valor anterior', "export const f = (x: { p?: string }) => import({ p: 'openai', ...x }.p)\n", ['G7 "openai"', 'G15 linha 1:']),

  legitimo('valor padrão que não é usado', "const pacotes = { ia: 'zod' } as const\nconst { ia = 'openai' } = pacotes\nconst abrir = (nome = 'openai') => import(nome)\nexport const f = () => [import(ia), import(pacotes.ia ?? 'openai'), abrir('zod')]\n"),
  legitimo('null, false, zero e texto vazio não chamam o valor padrão', "const { a = 'openai', b = 'openai', c = 'openai', d = 'openai' } = { a: null, b: false, c: 0, d: '' }\nexport const f = () => [a, b, c, d].map((nome) => import(nome as string))\n"),
  indireto('valor padrão usado: a propriedade falta, vale undefined ou pode valer', "const vazio: { p?: string } = {}\nconst { p: a = 'openai' } = vazio\nconst { p: b = 'openai' } = { p: undefined }\nexport const f = (x: boolean) => {\n  const { p: c = 'openai' } = { p: x ? 'zod' : undefined }\n  return [\n    import(a),\n    import(b),\n    import(c),\n  ]\n}\n", ['G7 linha 7:', 'G7 linha 8:', 'G7 linha 9:']),
  indireto('valor padrão com o objeto trocado depois, e em parâmetro', "let o: { p?: string } = { p: 'zod' }\nexport const g = () => {\n  o = {}\n}\nconst h = ({ p = 'express' }: { p?: string }) => import(p)\nexport const f = () => {\n  const { p = 'openai' } = o\n  return [import(p), h({})]\n}\n", ['G6 linha 5:', 'G7 linha 8:']),

  legitimo('objetos que se espalham em ciclo, sem travar', "export const f = () => {\n  const pegar = (): Record<string, string> => ({ ...a, q: b.q })\n  const a: Record<string, string> = { p: 'zod', ...(Math.random() > 2 ? pegar() : {}) }\n  const b: Record<string, string> = { ...a, q: a.p }\n  const { p = 'zod', q = p } = b\n  return import(q)\n}\n"),
  legitimo('função recursiva que espalha o próprio resultado', "type No = { nome: string; filho?: No }\nexport function achatar(no: No): Record<string, string> {\n  return no.filho ? { ...achatar(no.filho), nome: no.nome } : { nome: no.nome }\n}\nexport const titulo = (no: No) => achatar(no).nome.toUpperCase()\n"),
  legitimo('funções de um parser com estado compartilhado, sem travar', analisador),
  indireto('process copiado para outro objeto', 'const p = { ...process }\nexport const x = p.env.PORT\n', ['G5 linha 1:']),
  indireto('laço sobre uma lista escrita', "export async function f() {\n  const m = []\n  for (const p of ['express', 'openai']) m.push(await import(p))\n  return m\n}\n", ['G6 "express"', 'G7 "openai"']),
  indireto('map sobre uma lista escrita', "export const f = () => Promise.all(['zod', 'openai'].map((p) => import(p)))\n", ['G7 "openai"']),
  indireto('objeto e lista mudados depois de criados', "const o: Record<string, string> = { ia: 'zod' }\nconst mesmo = o\nmesmo.ia = 'openai'\nconst l = ['zod']\nl.unshift('express')\nexport const f = () => [import(o.ia), import(l[0])]\n", ['G6 "express"', 'G7 "openai"']),
  indireto('argumento do construtor e campo privado', "class Leitor {\n  #nome = 'openai'\n  constructor(private sistema: NodeJS.Process) {}\n  porta() {\n    return [this.sistema.env.PORT, import(this.#nome)]\n  }\n}\nexport const f = () => new Leitor(process).porta()\n", ['G5 linha 5:', 'G7 "openai"']),
  indireto('process e require guardados em globalThis', "declare global {\n  var sistema: NodeJS.Process, abrir: NodeJS.Require\n}\nglobalThis.sistema = process\nglobalThis.abrir = require\nexport const f = () => [sistema.env.PORT, abrir('openai')]\n", ['G5 linha 6:', 'G7 "openai"']),
  indireto('caminho direto até node_modules', "import express from '../../node_modules/express/index.js'\nexport const f = () => [express, import('../../node_modules/openai/index.js')]\n", ['G6 linha 1:', 'G7 linha 2:']),
  indireto('Object.assign e campo da classe derivada', "const o = { ia: 'zod' }\nObject.assign(o, { ia: 'openai' })\nclass Base {\n  protected nome = 'zod'\n  abrir() {\n    return import(this.nome)\n  }\n}\nexport class Outra extends Base {\n  protected nome = 'express'\n}\nexport const f = () => import(o.ia)\n", ['G6 linha 6:', 'G7 linha 12:']),
  indireto('função chamada por quem carrega o arquivo com import()', "export const abrir = (nome: string) => import(nome)\nexport const ver = (p: NodeJS.Process) => p.env.PORT\n", ['G5 linha 2:', 'G7 linha 1:'], { [fontes]: "export const f = async () => {\n  const m = await import('./caso')\n  const { abrir } = m\n  return [m.ver(process), abrir('openai')]\n}\n" }),
  indireto('bind, no require e num método', "class Leitor {\n  constructor(private nome: string) {\n    this.abrir = this.abrir.bind(this)\n  }\n  abrir() {\n    return import(this.nome)\n  }\n}\nexport const f = () => [require.bind(null)('openai'), new Leitor('express').abrir()]\n", ['G6 linha 6:', 'G7 linha 9:']),
  indireto('mudança que vem de fora: namespace dentro de outro e protótipo', "namespace A {\n  export namespace B {\n    export const pacotes = { ia: 'zod' }\n  }\n}\nA.B.pacotes.ia = 'openai'\nclass Leitor {\n  nome() {\n    return 'zod'\n  }\n}\nLeitor.prototype.nome = () => 'express'\nexport const f = () => [import(A.B.pacotes.ia), import(new Leitor().nome())]\n", ['G6 linha 13:', 'G7 linha 13:']),
  indireto('createRequire guardado, e arquivo carregado por ele', "import { createRequire } from 'node:module'\nconst abrir = { com: createRequire(__filename) }\nexport const f = () => [abrir.com('./caso-fontes').ler(process), abrir.com('openai')]\n", ['G7 linha 3:'], { [fontes]: 'export const ler = (p: NodeJS.Process) => p.pid\n' }),
  legitimo('process só com o que não é env', "process.on('SIGTERM', () => process.exit(0))\nexport const g = [process.on.bind(process), process.stdout.write.bind(process.stdout)]\nexport const f = (k: 'pid' | 'title') => [process[k], process.argv[2], process.cwd()]\n"),
  legitimo('env que não é o do process', "import * as config from '../config/env'\ntype Linha = { env: string }\nexport const f = (linhas: Linha[], s?: { app: Linha }) => [config.env.port, s?.app.env, ...linhas.map((l) => l.env), ...linhas.map(({ env }) => env)]\n"),

  um('G6', 'require de multer', servico, "export const m = require('multer')\n"),
  um('G6', 'tipo embutido', servico, "export type R = import('express').Request\n"),
  um('G6', 'reexporta de http', servico, "export type { Auth } from '../http/middlewares/auth'\n"),
  um('G6', 'tipos do núcleo do Express', servico, "import type { Request } from 'express-serve-static-core'\nexport type R = Request\n"),
  um('G6', 'namespace global', servico, 'export const f = (a: Express.Multer.File) => a.size\n'),
  um('G6', 'referência de tipos', servico, '/// <reference types="express" />\nexport const x = 1\n'),
  um('G6', 'subpasta de services', 'api/src/services/a/caso.ts', "import type { Auth } from '../../http/middlewares/auth'\nexport type A = Auth\n"),

  um('G6', 'import() com constante', servico, "const pacote = 'express'\nexport const f = () => import(pacote)\n"),
  um('G6', 'import() com constante entre parênteses e as const', servico, "const pacote = ('express' as const)\nexport const f = () => import((pacote))\n"),
  um('G6', 'import() com constante de objeto', servico, "const pacotes = { http: 'multer' }\nexport const f = () => import(pacotes.http)\n"),
  um('G6', 'import() com escolha', servico, "export const f = (x: boolean) => import(x ? 'express' : 'zod')\n"),
  um('G6', 'import() de http com constante', servico, "const alvo = '../http/errors'\nexport const f = () => import(alvo)\n"),
  um('G6', 'subpasta dist', 'api/src/services/dist/caso.ts', "import type { Request } from 'express'\nexport type R = Request\n"),
  passa('G6', 'mesmo nome em outro escopo, e destino desconhecido', servico, "export const f = () => {\n  const pacote = 'express'\n  return pacote\n}\nexport const g = () => {\n  const pacote = 'zod'\n  return import(pacote)\n}\nexport const h = (pacote: string) => import(pacote)\n// import('express')\n"),

  um('G7', 'subcaminho', 'api/src/jobs/caso.ts', "import { APIError } from 'openai/error'\nexport const x = APIError\n"),
  um('G7', 'import de tipo', 'api/src/domain/caso.ts', "import type OpenAI from 'openai'\nexport type O = OpenAI\n"),
  um('G7', 'import() em main', 'api/src/caso.ts', "export const f = () => import('openai')\n"),
  um('G7', 'require com constante', servico, "const ia = 'openai'\nexport const x = require(ia)\n"),
  um('G7', 'require com outro nome', servico, "const carregar = require\nexport const x = carregar('openai')\n"),
  um('G7', 'createRequire', servico, "import { createRequire } from 'node:module'\nconst carregar = createRequire(__filename)\nexport const x = carregar('openai')\n"),
  { regra: 'G7', nome: 'constante de outro arquivo', arquivos: { 'api/src/domain/caso-ia.ts': "export const IA = 'openai'\n", [servico]: "import { IA } from '../domain/caso-ia'\nexport const f = () => import(IA)\n" }, cita: servico },
  passa('G7', 'require que é outra função', servico, 'const require = (nome: string) => nome\nexport const x = require(\'openai\')\n'),
  passa('G7', 'integrations, com constante', 'api/src/integrations/caso.ts', "const ia = 'openai'\nexport const f = () => import(ia)\n"),
  passa('G7', 'integrations', 'api/src/integrations/caso.ts', "import OpenAI from 'openai'\nexport const x = OpenAI\n"),

  um('G8', "import('x').Tipo", front, "export type T = import('../../api/src/domain/ticket').Ticket\n"),
  um('G8', 'export * from', front, "export * from '../../api/src/domain/ticket'\n"),
  um('G8', 'fora de web/src', 'web/caso.ts', "import type { Role } from '../api/src/domain/user'\nexport type R = Role\n"),
  um('G8', 'json da API, em tsx', 'web/src/caso.tsx', "import pacote from '../../api/package.json'\nexport const x = <b>{pacote.name}</b>\n"),
  um('G8', 'import.meta.glob', front, "export const x = import.meta.glob('../../api/src/domain/ticket.ts')\n"),
  um('G8', 'import.meta.glob a partir da pasta do pacote, em lista', front, "export const x = import.meta.glob(['./pages/*.tsx', '/../api/src/domain/*.ts'])\n"),
  passa('G8', 'pasta web/src/api', front, "import { getStats } from './api/stats'\nexport const x = getStats\n"),

  { regra: 'G9', nome: 'só de tipo', arquivos: { 'api/src/domain/ca.ts': "import type { B } from './cb'\nexport type A = { b: B }\n", 'api/src/domain/cb.ts': "import type { A } from './ca'\nexport type B = { a?: A }\n" }, cita: 'api/src/domain/ca.ts' },
  {
    regra: 'G9',
    nome: 'três arquivos, com export from e import()',
    arquivos: { 'web/src/ca.ts': "export { b } from './cb'\n", 'web/src/cb.ts': "export const b = () => import('./cc')\n", 'web/src/cc.ts': "import { b } from './ca'\nexport const c = b\n" },
    cita: 'web/src/cb.ts',
  },
  { regra: 'G9', nome: 'import() com constante', arquivos: { 'api/src/domain/ca.ts': "const alvo = './cb'\nexport const b = () => import(alvo)\n", 'api/src/domain/cb.ts': "import { b } from './ca'\nexport const c = b\n" }, cita: 'api/src/domain/cb.ts' },
  um('G9', 'importa a si mesmo', servico, "import * as eu from './caso'\nexport const x: unknown = eu\n"),

  um('G10', 'tipo exportado sem uso', servico, 'export type Sobra = string\n'),
  { regra: 'G10', nome: 'tipo sem uso em arquivo usado', arquivos: { 'web/src/utils/error.ts': "export type Sobra = string\nexport function errorMessage(err: unknown) {\n  return err instanceof Error ? err.message : 'x'\n}\n" }, cita: 'web/src/utils/error.ts' },
  { regra: 'G13', nome: 'tag que faz o knip ignorar o export', arquivos: { 'web/src/utils/error.ts': "/** @public */\nexport const sobra = 1\nexport function errorMessage(err: unknown) {\n  return err instanceof Error ? err.message : 'x'\n}\n" }, cita: 'web/src/utils/error.ts' },
  um('G10', 'componente sem uso', 'web/src/components/Caso.tsx', 'export default function Caso() {\n  return null\n}\n'),
  { regra: 'G10', nome: 'dependência de desenvolvimento no front', dependencia: ['web', 'devDependencies', 'left-pad'], cita: 'web/package.json left-pad' },
  { regra: 'G10', nome: 'dependência opcional', dependencia: ['api', 'optionalDependencies', 'left-pad'], cita: 'api/package.json left-pad' },
  { regra: 'G10', nome: 'dependência par', dependencia: ['api', 'peerDependencies', 'left-pad'], cita: 'api/package.json left-pad' },
  { regra: 'G10', nome: 'pacote de tipos sem uso', dependencia: ['api', 'devDependencies', '@types/lodash'], cita: 'api/package.json @types/lodash' },

  {
    regra: 'G10',
    so: 'G3,G10',
    nome: 'exports sem uso num teste que passa',
    arquivos: { [teste]: testeCom('export type TipoSemUso = number\nexport const valorSemUso = 10\n') },
    espera: [{ regra: 'G10', cita: teste, diz: ['export sem uso: valorSemUso', 'export de tipo sem uso: TipoSemUso'] }],
  },
  { regra: 'G10', nome: 'export sem uso num teste de integração', arquivos: { 'api/test/integration/caso.test.ts': testeCom('export const valorSemUso = 10\n') }, espera: [{ regra: 'G10', cita: 'api/test/integration/caso.test.ts', diz: ['valorSemUso'] }] },
  passa('G10', 'teste sem export', teste, testeCom('')),
  { regra: 'G10', nome: 'export de teste usado por outro teste', passa: true, arquivos: { [teste]: testeCom('export const valor = 10\n'), 'api/src/services/caso-b.test.ts': "import { expect, it } from 'vitest'\nimport { valor } from './caso.test'\nit('usa', () => expect(valor).toBe(10))\n" } },
  um('G10', 'arquivo sem uso em subpasta dist da API', 'api/src/services/dist/caso.ts', 'export const x = 1\n'),
  um('G10', 'arquivo sem uso em subpasta dist do front', 'web/src/utils/dist/caso.ts', 'export const x = 1\n'),
  {
    regra: 'G10',
    nome: 'o Git só ignora a saída dos builds',
    ignorados: { 'api/dist/main.js': true, 'web/dist/index.html': true, 'web/node_modules/x/dist/index.js': true, 'api/src/services/dist/caso.ts': false, 'web/src/utils/dist/caso.ts': false },
  },
  { regra: 'G10', so: 'G2,G5,G10', nome: 'saída dos builds fora da análise', passa: true, arquivos: { 'api/dist/caso.js': 'const sobra = process.env.X\n', 'web/dist/assets/caso.js': 'const sobra = 1\n' } },

  um('G10', 'css sem uso no front', 'web/src/velho.css', 'a {}\n'),
  um('G10', 'css sem uso em subpasta', 'web/src/pages/velho.css', 'a {}\n'),
  um('G10', 'json sem uso na API', 'api/src/domain/dados.json', '{}\n'),
  um('G10', 'json sem uso no front', 'web/src/dados.json', '{}\n'),
  um('G10', 'imagem sem uso', 'web/src/logo.svg', '<svg/>\n'),
  { regra: 'G10', nome: 'css citado só em comentário', arquivos: { 'web/src/velho.css': 'a {}\n' }, acrescenta: { 'web/src/styles.css': "\n/* @import './velho.css'; */\n", 'web/src/main.tsx': "\n// import './velho.css'\n" }, cita: 'web/src/velho.css' },
  { regra: 'G10', nome: 'dois css que só se importam', arquivos: { 'web/src/a.css': "@import './b.css';\n", 'web/src/b.css': "@import './a.css';\n" }, espera: [{ regra: 'G10', cita: 'web/src/a.css', diz: ['arquivo sem uso'] }, { regra: 'G10', cita: 'web/src/b.css', diz: ['arquivo sem uso'] }] },
  { regra: 'G10', nome: 'json sem uso com o nome de um módulo importado', arquivos: { [servico]: 'export const f = () => 1\n', [teste]: testeQueUsa, 'api/src/services/caso.json': '{}\n' }, espera: [{ regra: 'G10', cita: 'api/src/services/caso.json', diz: ['arquivo sem uso'] }] },
  { regra: 'G10', nome: 'json carregado sem a extensão', passa: true, arquivos: { 'api/src/services/dados.json': '{ "a": 1 }\n', [servico]: "const dados = require('./dados')\nexport const f = () => dados.a\n", [teste]: testeQueUsa } },
  { regra: 'G10', nome: 'json usado por serviço com teste', passa: true, arquivos: { 'api/src/services/dados.json': '{ "a": 1 }\n', [servico]: "import dados from './dados.json'\nexport const f = () => dados.a\n", [teste]: testeQueUsa } },
  { regra: 'G10', nome: 'css e imagens em uso', passa: true, arquivos: { 'web/src/base.css': "a { background: url('./fundo.svg') }\n", 'web/src/fundo.svg': '<svg/>\n', 'web/src/logo.svg': '<svg/>\n', 'web/src/icone.svg': '<svg/>\n' }, acrescenta: { 'web/src/styles.css': '\n@import url(base.css);\n', 'web/src/main.tsx': "\nvoid new URL('./logo.svg', import.meta.url)\n", 'web/index.html': '<link rel="icon" href="/src/icone.svg" />\n' } },

  um('G11', 'endereço em template', servico, 'export const u = (p: number) => `http://localhost:${p}/api`\n'),
  um('G11', 'valor padrão na configuração', 'web/src/config/caso.ts', "export const u = import.meta.env.VITE_API_URL || 'http://localhost:4000'\n"),
  um('G11', 'pasta temporária fixa', servico, "export const pasta = '/tmp/balcao'\n"),
  um('G11', 'porta em listen', 'api/src/http/caso.ts', "import express from 'express'\nexport const s = express().listen(4000)\n"),
  um('G12', 'cliente próprio no worker', 'api/src/jobs/caso.ts', "import { PrismaClient } from '@prisma/client'\nexport const p = new PrismaClient()\n"),
  { regra: 'G12', nome: 'cliente do repositório usado no worker', acrescenta: { 'api/src/jobs/triage-worker.ts': "\nimport { prisma } from '../repositories/prisma'\nvoid prisma.ticket.count()\n" }, cita: 'api/src/jobs/triage-worker.ts' },
  um('G12', 'cliente do repositório por import()', servico, "export const f = () => import('../repositories/prisma')\n"),
  ...[
    ['reexportado', "export { prisma as banco } from './prisma'\n", 'banco.ticket.count()'],
    ['guardado em outra constante', "import { prisma } from './prisma'\nexport const banco = prisma\n", 'banco.ticket.count()'],
    ['devolvido por uma função', "import { prisma } from './prisma'\nexport const banco = () => prisma\n", 'banco().ticket.count()'],
    ['estendido', "import { prisma } from './prisma'\nexport const banco = prisma.$extends({})\n", 'banco.ticket.count()'],
    ['reduzido a uma tabela', "import { prisma } from './prisma'\nexport const banco = prisma.ticket\n", 'banco.count()'],
    ['entregue numa transação', "import type { Prisma } from '@prisma/client'\nimport { prisma } from './prisma'\nexport const banco = (f: (tx: Prisma.TransactionClient) => Promise<number>) => prisma.$transaction(f)\n", 'banco((tx) => tx.ticket.count())'],
  ].map(([nome, repositorio, uso]) => ({
    regra: 'G12',
    nome: `cliente ${nome} por outro repositório`,
    arquivos: { 'api/src/repositories/caso-repository.ts': repositorio },
    acrescenta: { 'api/src/jobs/triage-worker.ts': `\nimport { banco } from '../repositories/caso-repository'\nvoid ${uso}\n` },
    espera: [{ regra: 'G12', cita: 'api/src/jobs/triage-worker.ts', diz: ['chega aqui por um repositório'] }],
  })),
  passa('G12', 'repositório usa o cliente', 'api/src/repositories/caso-repository.ts', "import { prisma } from './prisma'\nexport const f = () => prisma.ticket.count()\n"),
  um('G13', 'ts-ignore', servico, '// @ts' + "-ignore\nexport const n: number = 'a'\n"),
  um('G13', 'describe.skip', 'api/src/services/caso.test.ts', "import { describe } from 'vitest'\ndescribe.skip('x', () => {})\n"),
  um('G13', 'teste desligado pelas opções', 'api/src/services/caso.test.ts', "import { it } from 'vitest'\nit('x', { skip: true }, () => {})\n"),
  um('G13', 'describe com todo nas opções', 'api/src/services/caso.test.ts', "import { describe } from 'vitest'\ndescribe('x', { 'todo': true }, () => {})\n"),
  passa('G13', 'outras opções do teste, e skip em objeto comum', 'api/src/services/caso.test.ts', "import { it } from 'vitest'\nit('x', { timeout: 10, skip: false }, () => {})\nexport const pagina = { skip: true }\n"),
  { regra: 'G14', nome: 'caminho que não existe no AGENTS.md', acrescenta: { 'AGENTS.md': '\nAs rotas ficam em `api/src/controllers/`.\n' }, cita: 'AGENTS.md' },
  { regra: 'G14', nome: 'script npm que não existe', acrescenta: { 'AGENTS.md': '\nRode `npm --prefix api run migrate`.\n' }, cita: 'AGENTS.md' },
  { regra: 'G14', nome: 'script que só existe em outro pacote', acrescenta: { 'AGENTS.md': '\nRode `npm test`.\n' }, cita: 'AGENTS.md' },
  { regra: 'G14', nome: 'script do pacote errado, num bloco', acrescenta: { 'docs/ambiente.md': '\n```bash\ncd web\nnpm test\n```\n' }, cita: 'docs/ambiente.md' },
  { regra: 'G14', nome: 'scripts do pacote certo', passa: true, acrescenta: { 'docs/ambiente.md': '\nRode `npm run gates`, `cd api && npm test`, `npm run build --prefix web` ou `npm ci`.\n\n```bash\ncd blackbox\nnpm ci && npm test\n```\n' } },
  { regra: 'G14', nome: 'commit que não existe', acrescenta: { 'docs/incidentes.md': '\nCommit: `0123456`\n' }, cita: 'docs/incidentes.md' },

  duvida('nome que vem de fora', servico, 'export const f = (nome: string) => import(nome)\n', `1: ${SEM_NOME}`),
  duvida('nome montado por função da linguagem', servico, "export const f = () => import(['open', 'ai'].join(''))\nexport const g = () => require('ia:openai'.slice(3))\n", 1, 2),
  duvida('nome lido de um texto', servico, "export const f = (texto: string) => import(JSON.parse(texto).pacote)\n", 1),
  duvida('asserção de tipo, que não prova nada', servico, "export const f = (nome: string) => {\n  const n = nome as 'zod'\n  const m: 'zod' = nome as 'zod'\n  return [\n    import(n),\n    import(m),\n    abrir(nome as 'zod'),\n  ]\n}\nconst abrir = (nome: 'zod') => import(nome)\n", `5: ${COM_AS}`, `6: ${COM_AS}`, `10: ${COM_AS}`),
  duvida('função entregue como valor', servico, "const abrir = (nome: string) => import(nome)\nexport const f = (nomes: string[]) => nomes.map(abrir)\n", 1),
  duvida('objeto que uma função de fora pode mudar', servico, "import mesclar from 'lodash.merge'\nconst o = { ia: 'zod' }\nmesclar(o, { ia: 'openai' })\nexport const f = () => import(o.ia)\n", 4),
  duvida('funções em ciclo', servico, "const a = (n: number): string => (n ? b(n) : a(n))\nconst b = (n: number): string => a(n)\nexport const f = () => import(a(1))\n", 3),
  duvida('valores demais', servico, `const nomes = [${Array.from({ length: 600 }, (_, i) => `'zod/${i}'`)}]\nexport const f = (i: number) => import(nomes[i])\n`, 2),
  duvida('nome que vem de fora, em integrations', 'api/src/integrations/caso.ts', 'export const f = (nome: string) => import(nome)\n', 1),
  duvida('nome que vem de fora, no front e num teste', 'web/src/caso.test.tsx', 'export const f = (nome: string) => import(`./${nome}`)\n', 1),
  duvida('chave desconhecida de process', servico, 'export const f = (k: keyof NodeJS.Process) => process[k]\n', 1),
  duvida('chave desconhecida de import.meta', front, 'export const f = (k: string) => (import.meta as unknown as Record<string, unknown>)[k]\n', 1),
  duvida('process inteiro numa função de fora, lido ou lançado', servico, "import { inspect } from 'node:util'\nexport const f = () => Object.values(process)\nexport const g = () => inspect({ p: process })\nexport const h = () => JSON.stringify({ a: { process } })\nexport const i = () => {\n  throw process\n}\n", 2, 3, 4, 6),
  duvida('require entregue a uma função de fora, ou chamado por call', servico, "export const f = () => ['openai'].map(require)\nexport const g = () => require.call(null, 'openai')\n", 1, 2),
  passa('G15', 'tipo com os nomes possíveis, e comparação que fecha o nome', servico, "export const f = (nome: 'zod' | 'node:fs') => import(nome)\nexport const g = (nome: string) => (nome === 'zod' ? import(nome) : undefined)\n"),
  passa('G15', 'process em config, e espião que diz a propriedade', 'api/src/config/caso.test.ts', "import { inspect } from 'node:util'\nimport { vi } from 'vitest'\nvi.spyOn(process, 'exit')\ninspect(process)\n"),
  passa('G15', 'espião que diz a propriedade', teste, "import { vi } from 'vitest'\nvi.spyOn(process, 'exit')\nvi.spyOn(globalThis, 'fetch')\n"),
  passa('G15', 'process guardado em classe que recebe as dependências', servico, "export class Registro {\n  constructor(private readonly sistema = process) {}\n  info(m: string) {\n    this.sistema.stdout.write(m)\n  }\n}\nexport class Servico {\n  constructor(private readonly registro = new Registro()) {}\n  f() {\n    this.registro.info('a')\n  }\n}\n"),
  passa('G15', 'process e objeto global em quem diz de que precisa', servico, "import { once } from 'node:events'\nconst CACHE = Symbol.for('caso.cache')\nexport const f = () => once(process, 'SIGTERM')\nexport const g = process.on.bind(process)\nexport const h = () => (globalThis as Record<symbol, unknown>)[CACHE]\nexport const i = (nome: 'platform' | 'arch', value: string) => Object.defineProperty(process, nome, { value })\n"),
  passa('G15', 'nomes que vêm de tipos e de tabelas do projeto', front, `const IDIOMAS = ['pt', 'en'] as const\ntype Item = { icone: 'casa' | 'sino' }\ntype Tela = ${Array.from({ length: 60 }, (_, i) => `'t${i}'`).join(' | ')}\nconst rotas = { inicio: './inicio', fim: './fim' }\nexport const f = (idioma: (typeof IDIOMAS)[number], tela: Tela) => [import(\`./idiomas/\${idioma}\`), import(\`./telas/\${tela}\`)]\nexport const g = (itens: Readonly<Item>[]) => itens.map((i) => import(\`./icones/\${i.icone}\`))\nexport const h = () => Object.values(rotas).map((rota) => import(rota))\n`),
  passa('G15', 'imagem com nome variável no front', front, "export const f = (nome: string) => new URL(`./img/${nome}.svg`, import.meta.url)\n"),
  {
    regra: 'G15',
    nome: 'programas gerados: nenhuma violação passa sem ser vista',
    confere: async () => (await conferirProgramas()).problemas,
  },

  { regra: 'G11', nome: 'exemplo versionado', patch: 'G11-endereco-fixo.patch', cita: 'api/src/services/exemplo-g11.ts' },
  { regra: 'G12', nome: 'exemplo versionado', patch: 'G12-prisma-fora-do-repositorio.patch', cita: 'api/src/jobs/exemplo-g12.ts' },
  { regra: 'G13', nome: 'exemplo versionado', patch: 'G13-supressao.patch', cita: 'web/src/utils/exemplo-g13.ts' },
  { regra: 'G14', nome: 'exemplo versionado', patch: 'G14-documento-que-mente.patch', cita: 'docs/exemplo-g14.md' },
  { regra: 'G15', nome: 'exemplo versionado', patch: 'G15-import-sem-nome.patch', cita: 'api/src/services/exemplo-g15.ts' },
]
