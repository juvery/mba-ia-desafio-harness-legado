// Violações escritas de várias formas, para provar que cada gate reconhece a regra e não só o exemplo do kit.
// `cita` é o que precisa estar na linha da regra; `passa` marca código legítimo que o gate não pode acusar.
const servico = 'api/src/services/caso.ts'
const rota = 'api/src/http/caso.ts'
const front = 'web/src/caso.ts'
const um = (regra, nome, arquivo, codigo) => ({ regra, nome, arquivos: { [arquivo]: codigo }, cita: arquivo })
const passa = (regra, nome, arquivo, codigo) => ({ ...um(regra, nome, arquivo, codigo), passa: true })

export const CASOS = [
  um('G1', 'argumento errado', servico, "export const n = Math.max('1')\n"),
  um('G1', 'módulo que não existe', servico, "import { x } from './nao-existe'\nexport const y = x\n"),
  um('G1', 'propriedade que falta, em tsx', 'web/src/caso.tsx', 'const P = (p: { nome: string }) => <b>{p.nome}</b>\nexport const x = <P />\n'),
  um('G1', 'retorno undefined em config', 'api/src/config/caso.ts', 'export function f(a: number): number {\n  if (a) return 1\n}\n'),
  um('G1', 'declaração .d.ts com tipo inexistente', 'api/src/domain/caso.d.ts', 'export declare const x: TipoQueNaoExiste\n'),

  um('G2', 'as any', servico, 'export const f = (v: unknown) => (v as any).nome\n'),
  um('G2', 'any em genérico', front, 'export const lista: Array<Record<string, any>> = []\n'),
  um('G2', 'parâmetro sem uso', servico, 'export const f = (a: number, b: number) => b\n'),
  um('G2', 'catch sem uso', servico, "export function f() {\n  try {\n    return JSON.parse('1')\n  } catch (e) {\n    return null\n  }\n}\n"),
  um('G2', 'desestruturação sem uso', servico, 'export function f(o: { a: number; b: number }) {\n  const { a, ...resto } = o\n  return resto\n}\n'),
  um('G2', 'import de tipo sem uso', servico, "import type { Ticket } from '../domain/ticket'\nexport const x = 1\n"),
  um('G2', 'função sem uso, em tsx', 'web/src/caso.tsx', 'function Sobra() {\n  return null\n}\nexport const x = 1\n'),
  um('G2', 'supressão não desliga a regra', servico, '/* eslint' + '-disable */\nexport const f = (v: any) => v\n'),
  um('G2', 'arquivo .mts', 'api/src/services/caso.mts', 'const sobra = 1\nexport const x = 2\n'),
  passa('G2', 'parâmetro obrigatório com _', servico, 'export const f = (_a: number, b: number) => b\n'),

  um('G3', 'asserção falha', 'api/src/domain/caso.test.ts', "import { expect, it } from 'vitest'\nit('x', () => expect([1]).toContain(2))\n"),
  um('G3', 'erro ao carregar', 'api/src/http/caso.test.ts', "import { it } from 'vitest'\nit('x', () => {})\nthrow new Error('ao carregar')\n"),
  um('G3', 'beforeAll falha', 'api/src/config/caso.test.ts', "import { beforeAll, describe, it } from 'vitest'\ndescribe('d', () => {\n  beforeAll(() => {\n    throw new Error('x')\n  })\n  it('x', () => {})\n})\n"),
  um('G3', 'promessa rejeitada solta', 'api/src/services/caso.test.ts', "import { it } from 'vitest'\nit('x', async () => {\n  void Promise.reject(new Error('solta'))\n  await new Promise((r) => setTimeout(r, 20))\n})\n"),
  um('G3', 'arquivo sem teste', 'api/src/services/caso.test.ts', 'export {}\n'),
  um('G3', 'it.only', 'api/src/services/caso.test.ts', "import { it } from 'vitest'\nit.only('x', () => {})\n"),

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

  um('G6', 'require de multer', servico, "export const m = require('multer')\n"),
  um('G6', 'tipo embutido', servico, "export type R = import('express').Request\n"),
  um('G6', 'reexporta de http', servico, "export type { Auth } from '../http/middlewares/auth'\n"),
  um('G6', 'tipos do núcleo do Express', servico, "import type { Request } from 'express-serve-static-core'\nexport type R = Request\n"),
  um('G6', 'namespace global', servico, 'export const f = (a: Express.Multer.File) => a.size\n'),
  um('G6', 'referência de tipos', servico, '/// <reference types="express" />\nexport const x = 1\n'),
  um('G6', 'subpasta de services', 'api/src/services/a/caso.ts', "import type { Auth } from '../../http/middlewares/auth'\nexport type A = Auth\n"),

  um('G7', 'subcaminho', 'api/src/jobs/caso.ts', "import { APIError } from 'openai/error'\nexport const x = APIError\n"),
  um('G7', 'import de tipo', 'api/src/domain/caso.ts', "import type OpenAI from 'openai'\nexport type O = OpenAI\n"),
  um('G7', 'import() em main', 'api/src/caso.ts', "export const f = () => import('openai')\n"),
  passa('G7', 'integrations', 'api/src/integrations/caso.ts', "import OpenAI from 'openai'\nexport const x = OpenAI\n"),

  um('G8', "import('x').Tipo", front, "export type T = import('../../api/src/domain/ticket').Ticket\n"),
  um('G8', 'export * from', front, "export * from '../../api/src/domain/ticket'\n"),
  um('G8', 'fora de web/src', 'web/caso.ts', "import type { Role } from '../api/src/domain/user'\nexport type R = Role\n"),
  um('G8', 'json da API, em tsx', 'web/src/caso.tsx', "import pacote from '../../api/package.json'\nexport const x = <b>{pacote.name}</b>\n"),
  um('G8', 'import.meta.glob', front, "export const x = import.meta.glob('../../api/src/domain/ticket.ts')\n"),
  passa('G8', 'pasta web/src/api', front, "import { getStats } from './api/stats'\nexport const x = getStats\n"),

  { regra: 'G9', nome: 'só de tipo', arquivos: { 'api/src/domain/ca.ts': "import type { B } from './cb'\nexport type A = { b: B }\n", 'api/src/domain/cb.ts': "import type { A } from './ca'\nexport type B = { a?: A }\n" }, cita: 'api/src/domain/ca.ts' },
  {
    regra: 'G9',
    nome: 'três arquivos, com export from e import()',
    arquivos: { 'web/src/ca.ts': "export { b } from './cb'\n", 'web/src/cb.ts': "export const b = () => import('./cc')\n", 'web/src/cc.ts': "import { b } from './ca'\nexport const c = b\n" },
    cita: 'web/src/cb.ts',
  },
  um('G9', 'importa a si mesmo', servico, "import * as eu from './caso'\nexport const x: unknown = eu\n"),

  um('G10', 'tipo exportado sem uso', servico, 'export type Sobra = string\n'),
  { regra: 'G10', nome: 'tipo sem uso em arquivo usado', arquivos: { 'web/src/utils/error.ts': "export type Sobra = string\nexport function errorMessage(err: unknown) {\n  return err instanceof Error ? err.message : 'x'\n}\n" }, cita: 'web/src/utils/error.ts' },
  { regra: 'G13', nome: 'tag que faz o knip ignorar o export', arquivos: { 'web/src/utils/error.ts': "/** @public */\nexport const sobra = 1\nexport function errorMessage(err: unknown) {\n  return err instanceof Error ? err.message : 'x'\n}\n" }, cita: 'web/src/utils/error.ts' },
  um('G10', 'componente sem uso', 'web/src/components/Caso.tsx', 'export default function Caso() {\n  return null\n}\n'),
  { regra: 'G10', nome: 'dependência de desenvolvimento no front', dependencia: ['web', 'devDependencies', 'left-pad'], cita: 'web/package.json left-pad' },
  { regra: 'G10', nome: 'dependência opcional', dependencia: ['api', 'optionalDependencies', 'left-pad'], cita: 'api/package.json left-pad' },
  { regra: 'G10', nome: 'dependência par', dependencia: ['api', 'peerDependencies', 'left-pad'], cita: 'api/package.json left-pad' },
  { regra: 'G10', nome: 'pacote de tipos sem uso', dependencia: ['api', 'devDependencies', '@types/lodash'], cita: 'api/package.json @types/lodash' },

  um('G11', 'endereço em template', servico, 'export const u = (p: number) => `http://localhost:${p}/api`\n'),
  um('G11', 'valor padrão na configuração', 'web/src/config/caso.ts', "export const u = import.meta.env.VITE_API_URL || 'http://localhost:4000'\n"),
  um('G11', 'pasta temporária fixa', servico, "export const pasta = '/tmp/balcao'\n"),
  um('G11', 'porta em listen', 'api/src/http/caso.ts', "import express from 'express'\nexport const s = express().listen(4000)\n"),
  um('G12', 'cliente próprio no worker', 'api/src/jobs/caso.ts', "import { PrismaClient } from '@prisma/client'\nexport const p = new PrismaClient()\n"),
  um('G13', 'ts-ignore', servico, '// @ts' + "-ignore\nexport const n: number = 'a'\n"),
  um('G13', 'describe.skip', 'api/src/services/caso.test.ts', "import { describe } from 'vitest'\ndescribe.skip('x', () => {})\n"),
  { regra: 'G14', nome: 'caminho que não existe no AGENTS.md', acrescenta: { 'AGENTS.md': '\nAs rotas ficam em `api/src/controllers/`.\n' }, cita: 'AGENTS.md' },
  { regra: 'G14', nome: 'script npm que não existe', acrescenta: { 'AGENTS.md': '\nRode `npm --prefix api run migrate`.\n' }, cita: 'AGENTS.md' },
  { regra: 'G14', nome: 'commit que não existe', acrescenta: { 'docs/incidentes.md': '\nCommit: `0123456`\n' }, cita: 'docs/incidentes.md' },

  { regra: 'G11', nome: 'exemplo versionado', patch: 'G11-endereco-fixo.patch', cita: 'api/src/services/exemplo-g11.ts' },
  { regra: 'G12', nome: 'exemplo versionado', patch: 'G12-prisma-fora-do-repositorio.patch', cita: 'api/src/jobs/exemplo-g12.ts' },
  { regra: 'G13', nome: 'exemplo versionado', patch: 'G13-supressao.patch', cita: 'web/src/utils/exemplo-g13.ts' },
  { regra: 'G14', nome: 'exemplo versionado', patch: 'G14-documento-que-mente.patch', cita: 'docs/exemplo-g14.md' },
]
