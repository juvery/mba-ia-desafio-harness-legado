// Põe o verificador à prova com programas gerados. Cada um leva um valor por caminhos indiretos até um import(), um require ou
// a leitura do env, e é executado para saber o que ele carrega ou lê de verdade. A resposta do verificador tem de dizer o
// mesmo ou admitir a dúvida. A lista de casos escrita à mão só prova as formas em que alguém pensou.
//   node scripts/gates/programas.mjs 5000 42    5000 combinações, com a semente 42
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import { analisar } from './simbolos.mjs'

// O que vem depois de → é a expressão que devolve o valor. E é o valor que a forma leva; I, um parecido, que não pode ser
// confundido com ele; T, o tipo dele; S, uma condição que pode dar os dois lados; de A a D, nomes novos. O que vem antes de
// ‖ fica em outro arquivo, que o resto importa por './M'. E só pode aparecer nele.

// Estas o verificador segue até o fim: ele diz exatamente o que acontece.
const SEGUIDAS = {
  constante: 'const A: T = E → A',
  'atribuição depois': 'let A: T; A = E → A',
  'atribuição por ??=': 'let A: T; A ??= E → A',
  'variável com dois valores': 'let A: T = I; if (S) A = E → A',
  escolha: '→ (S ? E : I)',
  'direita de ??': 'const A: any = undefined → (A ?? E)',
  'direita de ?? que não é usada': '→ (E ?? I)',
  'direita de ?? que sobra': '→ (I ?? E)',
  'direita de || que sobra': '→ (I || E)',
  vírgula: '→ (0, E)',
  propriedade: 'const A = { k: E, j: I } → A.k',
  'propriedade por chave': "const A = { k: E, j: I }; const B = 'k' → A[B]",
  'propriedade abreviada': 'const A: T = E; const B = { A } → B.A',
  'propriedade de dentro': 'const A = { a: { k: E }, k: I } → A.a.k',
  'definição que troca a anterior': 'const A = { k: I }; const B = { ...A, k: E } → B.k',
  'definição trocada depois': 'const A = { k: E }; const B = { ...A, k: I } → B.k',
  'cópia que pode trocar': 'const A = { k: I, ...(S ? { k: E } : {}) } → A.k',
  'definição trocada por chave': "const A = { k: E }; const B = 'k'; const C = { ...A, [B]: I } → C.k",
  'definição trocada por outro objeto': 'const A = { k: E }; const B = { k: I }; const C = { ...A, ...B } → C.k',
  desestruturação: 'const { k: A } = { k: E, j: I } → A',
  'desestruturação de dentro': 'const { a: { k: A } } = { a: { k: E } } → A',
  'desestruturação por chave': "const A = 'k'; const { [A]: B } = { k: E, j: I } → B",
  'valor padrão usado': 'const A: any = {}; const { k: B = E } = A → B',
  'valor padrão que não é usado': 'const { k: A = I } = { k: E } → A',
  'valor padrão que sobra': 'const { k: A = E } = { k: I } → A',
  'valor padrão que sobra numa atribuição': 'let A: T; ({ k: A = E } = { k: I }) → A',
  'valor padrão que sobra numa lista': 'let A: T; [A = E] = [I] → A',
  'atribuição por desestruturação': 'let A: T; ({ k: A } = { k: E, j: I }) → A',
  'atribuição por desestruturação de lista': 'let A: T; [A] = [E] → A',
  'item de lista': 'const A = [I, E] → A[1]',
  'item desestruturado': 'const [, A] = [I, E] → A',
  'laço pela lista': 'let A: T; for (const B of [E]) A = B → A',
  'laço com desestruturação': 'let A: T; for (const { k } of [{ k: E }]) A = k → A',
  'índice variável': 'const A = [E]; let B = 0; B++ → A[B - 1]',
  'itens trocados de lugar': 'const A: any[] = [E]; let B = 0; B++; [A[B - 1]] = [A[B - 1]] → A[0]',
  função: 'const A = () => (E) → A()',
  'função com return': 'function A() { return E } → A()',
  'função assíncrona': 'const A = async () => (E); const B = await A() → B',
  'função que devolve função': 'const A = () => () => (E) → A()()',
  'função com outro nome': 'const A = (p: T) => p; const B = A → B(E)',
  'método desestruturado': 'const A = { f: (p: T) => p }; const { f: B } = A → B(E)',
  callback: 'const A = (f: any) => f(E) → A((p: T) => p)',
  argumento: 'const A = (p: T) => p → A(E)',
  'argumento desestruturado': 'const A = ({ k }: any) => k → A({ k: E, j: I })',
  'segundo argumento': 'const A = (_: any, p: T) => p → A(I, E)',
  'argumento padrão usado': 'const A = (p: T = E) => p → A()',
  'argumento padrão que não é usado': 'const A = (p: T = I) => p → A(E)',
  'argumento padrão que sobra': 'const A = (p: T = E) => p → A(I)',
  'função chamada na hora': '→ ((p: T) => p)(E)',
  'item entregue por forEach': 'let A: T; [E].forEach((p: T) => { A = p }) → A',
  then: 'const A = await Promise.resolve(E).then((p: T) => p) → A',
  'membro estático': 'class A { static k: T = E } → A.k',
  'bloco estático': 'class A { static k: T; static { this.k = E } } → A.k',
  'campo de classe': 'class A { k: T = E; f() { return this.k } } → new A().f()',
  'campo privado': 'class A { #k: T = E; f() { return this.#k } } → new A().f()',
  'campo herdado': 'class A { k: T = E } class B extends A {} → new B().k',
  'campo da classe derivada': 'class A { k?: T; f() { return this.k } } class B extends A { k: T = E } → new B().f()',
  'argumento do construtor': 'class A { k: T; constructor(p: T) { this.k = p } } → new A(E).k',
  'método chamado por super': 'class A { f(p: T) { return p } } class B extends A { f(p: T) { return super.f(p) } } → new B().f(E)',
  getter: 'const A = { get k() { return E } } → A.k',
  'this do objeto': 'const A = { k: E, f() { return this.k } } → A.f()',
  namespace: 'namespace A { export const k: T = E } → A.k',
  'Object.freeze': 'const A = Object.freeze({ k: E }) → A.k',
  'Reflect.get': "→ Reflect.get({ k: E }, 'k')",
  'propriedade criada depois': 'const A: any = {}; A.k = E → A.k',
  'propriedade criada por outro nome': 'const A: any = {}; const B = A; B.k = E → A.k',
  'propriedade criada por uma função': 'const A: any = {}; const B = (x: any) => { x.k = E }; B(A) → A.k',
  push: 'const A: any[] = []; A.push(E) → A[0]',
  'push pelos colchetes': "const A: any[] = []; A['push'](E) → A[0]",
  'Object.assign': 'const A: any = {}; Object.assign(A, { k: E }) → A.k',
  'Object.assign por outro nome': 'const A: any = {}; const B = A; Object.assign(B, { k: E }) → A.k',
  'Object.assign num objeto criado por função': 'const A = (): any => ({}); const B = A(); Object.assign(B, { k: E }) → B.k',
  'Object.assign numa função do projeto': 'const A = (o: any) => { Object.assign(o, { k: E }) }; const B: any = {}; A(B) → B.k',
  'Object.assign num pedaço desestruturado': 'const A: any = { a: {} }; const { a: B } = A; Object.assign(B, { k: E }) → A.a.k',
  'Object.assign num campo de classe': 'const A: any = {}; class B { constructor(private o: any) {} f() { Object.assign(this.o, { k: E }) } } new B(A).f() → A.k',
  'outro arquivo': "export const A: T = E ‖ import { A as B } from './M' → B",
  'import *': "export const A: T = E ‖ import * as B from './M' → B.A",
  'import * desestruturado': "export const A: T = E ‖ import * as B from './M'; const { A: C } = B → C",
  'export default': "export default E ‖ import A from './M' → A",
  'export default de propriedade': "const A = { k: E }; export default A.k ‖ import B from './M' → B",
  'export * de outro arquivo': "export const A: T = E ‖ export * from './M' ‖ import { A as B } from './M' → B",
  'import() de arquivo do projeto': "export const A: T = E ‖ const { A: B } = await import('./M') → B",
  'função de arquivo carregado por import()': "export const A = (p: T) => p; export const B: T = E ‖ const C = await import('./M') → C.A(C.B)",
  'função desestruturada de import *': "export const A = (p: T) => p; export const B: T = E ‖ import * as C from './M'; const { A: D } = C → D(C.B)",
  'resto de objeto': 'const { j: A, ...B } = { k: E, j: I } → B.k',
  'propriedade trocada': 'const A = { k: I }; const B = A; if (S) B.k = E → A.k',
  'propriedade com símbolo': "const A = Symbol('k'); const B = { [A]: E } → B[A]",
  'Object.values': '→ Object.values({ k: E })[0]',
  'Object.entries': 'let A: any; for (const [, x] of Object.entries({ k: E })) A = x → A',
  'resultado de map': '→ [E].map((p: T) => p)[0]',
  'resultado de at': '→ [E].at(0)',
  'resultado de filter': '→ [E].filter(() => true)[0]',
  'resultado de find': '→ [E].find(() => true)',
  'Array.from': '→ Array.from([E])[0]',
  'argumento resto': 'const A = (...p: any[]) => p[0] → A(E)',
  'Promise.all': 'const [A] = await Promise.all([E]) → A',
  'Object.assign num item achado': 'const A: any[] = [{}]; Object.assign(A.find(() => true), { k: E }) → A[0].k',
  'estático herdado': 'class A { static k?: T } class B extends A {} A.k = E → B.k',
  'this da classe derivada, num estático': 'class A { static k: T; static f() { return this.k } } class B extends A { static k: T = E } → B.f()',
  'método encadeado': 'class A { k: any; por(x: any) { this.k = x; return this } } → new A().por(E).k',
  valueOf: 'const A: any = { k: E } → A.valueOf().k',
  'getter com setter': 'const A = { get k(): any { return E }, set k(_x: any) {} } → A.k',
  enum: 'enum A { k = E as any } → (A as any).k',
  'namespace dentro de outro': 'namespace A { export namespace B { export const k: T = E } } → A.B.k',
  'export * as': "export const A: T = E ‖ export * as B from './M' ‖ import * as C from './M' → C.B.A",
  'laço pelas chaves': 'const A: any = { k: E }; let B: any; for (const x in A) B = A[x] → B',
  'then sem função': 'const A = await Promise.resolve(E as any).then(undefined) → A',
}

// Por estas ele pode se perder. Basta que não deixe passar: ou diz o que acontece, ou admite a dúvida, e a G15 acusa.
const OUTRAS = {
  setter: 'const A = { v: I, set k(x: any) { this.v = x } }; A.k = E → A.v',
  'propriedade apagada antes da cópia': 'const A = { k: E }; const B: any = { k: I }; delete B.k; const C: any = { ...A, ...B } → C.k',
  'getter de classe, que a cópia não leva': 'const A = { k: E }; class B { get k(): any { return I } } const C: any = { ...A, ...new B() } → C.k',
  'lista esvaziada': 'const A: any[] = [I]; A.pop(); const [B = E] = A → B',
  'lista cortada': 'const A: any[] = [I]; A.length = 0; const [B = E] = A → B',
  'lista mexida por nome calculado': "const A: any = [I]; const B = 'pop'; A[B](); const [C = E] = A → C",
  'resto de classe com getter': 'class A { j = 1; get k(): any { return I } } const { j: B, ...C }: any = new A() → (C.k ?? E)',
  'estático herdado, que a cópia não leva': 'class A { static k: any = I } class B extends A {} const C: any = { ...{ k: E }, ...B } → C.k',
  'campo lido antes da vez dele': 'class A { j: any = this.f(); k: any = I; f(): any { return this.k ?? E } } → new A().j',
  'set sem get': 'const A: any = { k: I, set k(x: any) { void x } } → (A.k ?? E)',
  'resto com chave incerta': "const A = S ? 'k' : 'j'; const { [A]: B, ...C }: any = { k: I, j: I } → ({ k: E, ...C } as any).k",
  'lista esvaziada por Object.assign': 'const A: any[] = [I]; Object.assign(A, { length: 0 }); const [B = E] = A → B',
  'lista esvaziada por Reflect.set': "const A: any[] = [I]; Reflect.set(A, 'length', 0); const [B = E] = A → B",
  'campo lido no prototype': 'class A { k: any = I } → ((A.prototype as any).k ?? E)',
  'campo lido pelo construtor de fora': 'let A: any; class B extends Map<any, any> { k: any = I; set(x: any, y: any) { A = this.k ?? E; return super.set(x, y) } } new B([[0, 0]]) → A',
  'toString chamado pela linguagem': "let A: any; const B = { toString(x: any = E) { A = x; return '' } }; B.toString(I); void `${B}` → A",
  'função que se chama por outro nome': 'const A: any = function f(p: any = E, x = 0): any { return x ? f() : p } → A(I, 1)',
  'função chamada com e sem argumento': 'let A: any; const B = (p: any = E) => { A = p }; B(I); B() → A',
  'await num objeto com then': 'const A: any = { then: (f: any) => f(undefined) }; const B = (await A) ?? E → B',
  'texto colado com null': "const A: any = { 'a-null': E, 'a-b': I }; const B = S ? null : 'b' → A[`a-${B}`]",
  'texto colado com undefined, que troca outra chave': "const A: any = undefined; const B: any = { k: E, [`k${A}`]: I } → B.k",
  'símbolo criado por uma função': 'const A = () => Symbol(); const B = A(); const C: any = { [B]: E, [A()]: I } → C[B]',
  'Reflect.get com chave undefined': 'const A: any = undefined → Reflect.get({ undefined: E }, A)',
  'Object.defineProperty devolve o objeto': "→ Object.defineProperty({ k: E }, 'j', { value: 1 }).k",
  'toString dado pelo nome': "const A = function (this: any) { this.k = E; return '' }; const B: any = { k: I, toString: A }; void `${B}` → B.k",
  'toString posto depois': "const A: any = { k: I }; A.toString = function (this: any) { this.k = E; return '' }; void `${A}` → A.k",
  'toString copiado': "const A = { toString(this: any) { this.k = E; return '' } }; const B: any = { k: I, ...A }; void `${B}` → B.k",
  'toString num campo de classe': "const A = function (this: any) { this.k = E; return '' }; class B { k: any = I; toString = A } const C = new B(); void `${C}` → C.k",
  'método herdado por __proto__ que muda o objeto': 'const A: any = { k: I, __proto__: { f(this: any) { this.k = E } } }; A.f() → A.k',
  'método chamado por etiqueta': 'const A = function (this: any, _: any) { this.k = E }; const B: any = { k: I, f: A }; void B.f`` → B.k',
  'then com nome calculado': "const A: any = { k: I, ['th' + 'en'](f: any) { f({ k: E }) } }; const B = await A → B.k",
  'símbolo virado texto': "const A = Symbol.for('k'); const B: any = { 'Symbol(k)': E, k: I } → B[String(A)]",
  'classe de cima que é trocada': 'let A = class { k: any = I }; A = class { k: any = E }; class B extends A {} → new B().k',
  'campo mudado pela classe de cima, que uma função devolve': "class A { k: any = 0; toString() { return '' } } const B = (x: typeof A) => class extends x { toString() { this.k = E; return '' } }; class C extends B(A) { k: any = I } const D = new C(); void `${D}` → D.k",
  'super da classe de cima que é trocada': 'let A = class { f(): any { return I } }; A = class { f(): any { return E } }; class B extends A { f() { return super.f() } } → new B().f()',
  'then posto depois': 'const A: any = { k: I }; A.then = (f: any) => f({ k: E }); const B = await A → B.k',
  'classe de cima com outro tipo': 'class A { k: any = I } class B extends A { k: any = E } const C: typeof A = B; class D extends C {} → new D().k',
  'classe de cima feita por uma função': 'class A { k: any = I } const B = (x: typeof A) => class extends x { k: any = E }; class C extends B(A) {} → new C().k',
  'toString por getter': "const A = function (this: any) { this.k = E; return '' }; const B: any = { k: I, get toString() { return A } }; void `${B}` → B.k",
  'toString também chamado por outro objeto': "const A: any = { k: I, toString() { this.k = E; return '' } }; const B: any = { f: A.toString }; B.f(); void `${A}` → A.k",
  'função com this num campo de classe': "class A { k: any = I; toString = function (this: any) { this.k = E; return '' } } const B = new A(); void `${B}` → B.k",
  'símbolo da linguagem pelos colchetes': "const A = function (this: any) { this.k = E; return '' }; const B: any = { k: I, [Symbol['toPrimitive']]: A }; void `${B}` → B.k",
  'texto igual ao nome de um símbolo': "const A: any = { [Symbol.for('k')]: E, 'Symbol.for k': I } → A[Symbol.for('k')]",
  'Symbol.name, que é um texto': '→ ({ Symbol: E } as any)[Symbol.name]',
  'toString posto por Object.assign': "const A = function (this: any) { this.k = E; return '' }; const B: any = { k: I }; Object.assign(B, { toString: A }); void `${B}` → B.k",
  'toString posto por defineProperty': "const A = function (this: any) { this.k = E; return '' }; const B: any = { k: I }; Object.defineProperty(B, 'toString', { value: A }); void `${B}` → B.k",
  'toString copiado duas vezes': "const A = { toString(this: any) { this.k = E; return '' } }; const B = { ...A }; const C: any = { k: I, ...B }; void `${C}` → C.k",
  __proto__: 'const A: any = { __proto__: { k: E } } → A.k',
  '__proto__ atribuído': 'const A: any = {}; A.__proto__ = { k: E } → A.k',
  protótipo: 'class A { f(p: T) { return p } } new A().f(I) → (A as any).prototype.f(E)',
  'protótipo da classe de cima': 'class A { f(): any { return I } } class B extends A {} (A.prototype as any).f = () => E → new B().f()',
  'constructor do objeto': 'class A { constructor(public k: T) {} } const B = new A(I) → new (B.constructor as any)(E).k',
  'função construtora': 'const A: any = function (this: any, p: T) { this.k = p } → new A(E).k',
  'função com namespace': 'function A() {} namespace A { export const k: T = E } → A.k',
  'variável declarada duas vezes': 'var A: any = I; var A: any = E → A',
  'objeto constante trocado': 'const A = { k: I } as const; Object.assign(A, { k: E }) → (A as any).k',
  'lista embaralhada': 'const A: any[] = [I, E]; A.reverse() → A[0]',
  'Object.create': 'const A = Object.create({ k: E }) → A.k',
  'Object.defineProperty': "const A: any = { k: I }; Object.defineProperty(A, 'k', { value: E }) → A.k",
  'Object.fromEntries': "→ Object.fromEntries([['k', E]]).k",
  'Reflect desestruturado': "const { get: A } = Reflect → A({ k: E }, 'k')",
  Proxy: '→ new Proxy({ k: E }, {}).k',
  'função que recebe dois valores': 'const A = (p: T) => p; A(I) → A(E)',
  Map: "→ new Map([['k', E]]).get('k')",
  'objeto guardado num Map': "const A: any = {}; const B = new Map([['k', A]]); Object.assign(B.get('k'), { k: E }) → A.k",
  Set: '→ [...new Set([E])][0]',
  'resultado de concat': '→ [I].concat([E])[1]',
  'resultado de reduce': '→ [E].reduce((_: any, p: T) => p, I)',
  'acumulador de reduce': 'let A: any; [0, 1].reduce((x: any) => { A = x; return E }, 0 as any) → A',
  'comparador de sort': 'let A: any; [E, E].sort((x: any) => { A = x; return 0 }) → A',
  'função dada a Array.from': '→ Array.from([(p: T) => p], (f: any) => f(E))[0]',
  'push por bind': 'const A: any[] = []; A.push.bind(A)(E) → A[0]',
  iterador: '→ [E][Symbol.iterator]().next().value',
  'iterador escrito à mão': 'const A: any = { [Symbol.iterator]: () => ({ next: () => ({ value: E }) }) }; const [B] = A → B',
  gerador: 'function* A() { yield E } const [B] = A() → B',
  'função chamada por call': 'const A = (p: T) => p; A(I) → A.call(null, E)',
  'função chamada por apply': 'const A = (p: T) => p → A.apply(null, [E])',
  'função chamada por bind': 'const A = (p: T) => p → A.bind(null, E)()',
  'Reflect.apply': 'const A = (p: T) => p → Reflect.apply(A, null, [E])',
  'função guardada numa lista': 'const A: any[] = []; A.push((p: T) => p) → A.map((f) => f(E))[0]',
  'função de etiqueta': 'const A = (_: any, p: T) => p → A`${E}`',
  'argumentos espalhados': 'const A = (_: any, p: any) => p → A(...([I, E] as [any, any]))',
  'argumento depois de espalhados': 'const A = (_: any, p: any) => p; const B: [any] = [I] → A(...B, E)',
  arguments: 'const A = function (_: any) { return arguments[0] } → A(E)',
  'método emprestado': 'class A { f(this: any) { return this.k } } const B: any = { k: E, f: A.prototype.f } → B.f()',
  'this trocado': 'class A { k: T = I; f() { return this.k } } → new A().f.call({ k: E } as any)',
  'this trocado por bind': 'class A { k: T = I; f() { return this.k } } const B = new A().f.bind({ k: E } as any) → B()',
  'this dado a map': 'class A { k: T = I; f() { return this.k } } → [0].map(new A().f, { k: E })[0]',
  'função com argumento preso': 'const A = (_: any, p: T) => p → A.bind(null, I)(E)',
  'construtor que devolve outro objeto': 'class A { constructor() { return { k: E } as any } } → (new A() as any).k',
  'chave null': 'const A: any = {}; A[null as any] = E → A.null',
  'objeto global por colchetes': ";(globalThis as any).A = E → (globalThis as any)['A']",
  exceção: 'let A: any; try { throw E } catch (x) { A = x } → A',
  'then com a promessa rejeitada': 'const A = await Promise.reject<any>(0).then(() => I, () => E) → A',
  'new Promise': 'const A = await new Promise<any>((f) => f(E)) → A',
  'objeto com then': 'const A = await ({ then: (f: any) => f(E) } as any) → A',
  'símbolo global escrito de dois jeitos': "const A = 'k'; const B: any = { [Symbol.for('k')]: E } → B[Symbol.for(A)]",
  'asserção de tipo': "const A = (p: 'zod') => p → A(E as any)",
  'tipo mais largo': "const A: { k: 'zod' } = { k: 'zod' }; const B: { k: T } = A; B.k = E → A.k",
}
const FORMAS = { ...SEGUIDAS, ...OUTRAS }

// Na execução, `carregar` e `processo` ficam no lugar de import() e require e no de process, e anotam o que aconteceu.
const VALORES = {
  texto: { T: 'string', I: "'express'", analise: ["'openai'", (e) => `import(${e})`], execucao: ["'openai'", (e) => `carregar(${e})`] },
  ambiente: { T: 'any', I: '{ env: 1 }', analise: ['process', (e) => `(${e}).env`], execucao: ['processo', (e) => `(${e}).env`] },
  carregador: { T: 'any', I: '(n: string) => n', analise: ['require', (e) => `(${e})('openai')`], execucao: ['carregar', (e) => `(${e})('openai')`] },
}

/** Os arquivos de um programa que passa o valor por cada forma da cadeia, uma dentro da outra. O último é o que usa o valor. */
function montar(programa, versao) {
  const { T, I, [versao]: [inicial, usar] } = VALORES[programa.tipo]
  const arquivos = [[]]
  let valor = inicial
  for (const [i, nome] of programa.cadeia.entries()) {
    const trocas = { E: `(${valor})`, I: `(${I})`, T, S: 'sorte()' }
    const trocar = (texto) => texto.replace(/\b[A-EIST]\b/g, (letra) => trocas[letra] ?? `${letra.toLowerCase()}${i}`).trim()
    const [preparo, resultado] = FORMAS[nome].split('→')
    for (const [parte, trecho] of preparo.split('‖').entries()) {
      if (parte > 0) arquivos.push([])
      arquivos.at(-1).push(trocar(trecho).replace("'./M'", `'./${programa.nome}_${arquivos.length - 2}'`))
    }
    valor = trocar(resultado)
  }
  arquivos.at(-1).push(`export const fim = ${usar(valor)}`)
  return arquivos.map((linhas, i) => [`${programa.nome}_${i}`, `${linhas.join('\n')}\n`])
}

/** O que o programa carrega ou lê, com as condições dando verdadeiro e dando falso. */
async function executar(programa, pasta) {
  const feito = new Set()
  Object.assign(globalThis, { carregar: (nome) => feito.add(nome), processo: { get env() { return feito.add('env') } } })
  for (const lado of [true, false]) {
    globalThis.sorte = () => lado
    const arquivos = montar(programa, 'execucao')
    const compilar = (codigo) => ts.transpileModule(codigo, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } }).outputText
    fs.mkdirSync(path.join(pasta, String(lado)), { recursive: true })
    for (const [nome, codigo] of arquivos) fs.writeFileSync(path.join(pasta, String(lado), `${nome}.mjs`), compilar(codigo).replace(/'(\.\/\w+)'/g, "'$1.mjs'"))
    await import(pathToFileURL(path.join(pasta, String(lado), `${arquivos.at(-1)[0]}.mjs`)))
  }
  return feito
}

/** O problema do programa, se o verificador deixou passar algo ou, numa forma que ele segue, disse outra coisa. */
async function conferir(programa, pasta) {
  const arquivos = montar(programa, 'analise')
  for (const [nome, codigo] of arquivos) fs.writeFileSync(path.join(pasta, `${nome}.ts`), codigo)
  const { fonteDe, especificadores, leiturasDoAmbiente, duvidas } = analisar(pasta, arquivos.map(([nome]) => `${nome}.ts`))
  const fontes = arquivos.map(([nome]) => fonteDe(`${nome}.ts`))
  const dito = new Set(fontes.flatMap(especificadores).map((e) => e.texto).filter((t) => !t.startsWith('.')))
  if (fontes.some((f) => leiturasDoAmbiente(f, 'process').length > 0)) dito.add('env')
  const emDuvida = fontes.some((f) => duvidas(f, 'process').length > 0)
  const feito = await executar(programa, pasta)
  const seguida = programa.cadeia.length === 1 && Object.hasOwn(SEGUIDAS, programa.cadeia[0])
  const erro = !emDuvida && !feito.isSubsetOf(dito) ? 'deixou passar' : seguida && (emDuvida || !dito.isSubsetOf(feito)) ? 'devia dizer exatamente o que acontece' : undefined
  if (!erro) return []
  const codigo = arquivos.map(([nome, texto]) => `// ${nome}.ts\n${texto}`).join('')
  return [`${erro}: ${programa.cadeia.join(' > ')}\n  acontece: ${[...feito]}; o verificador diz: ${[...dito]}${emDuvida ? ' e dúvida' : ''}\n${codigo}`]
}

/** Confere cada forma sozinha e mais `quantos` combinações sorteadas. */
export async function conferirProgramas(quantos = 1000, semente = 7) {
  let estado = semente
  // mulberry32: um sorteio que se repete com a mesma semente e não entra em ciclo curto.
  const sortear = (lista) => {
    estado = (estado + 0x6d2b79f5) | 0
    let t = Math.imul(estado ^ (estado >>> 15), 1 | estado)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return lista[((t ^ (t >>> 14)) >>> 0) % lista.length]
  }
  const formas = Object.keys(FORMAS)
  const tipos = Object.keys(VALORES)
  const programas = [
    ...formas.flatMap((forma) => tipos.map((tipo) => ({ tipo, cadeia: [forma] }))),
    ...Array.from({ length: quantos }, () => ({ tipo: sortear(tipos), cadeia: Array.from({ length: sortear([2, 3, 4]) }, () => sortear(formas)) })),
  ].map((programa, i) => ({ ...programa, nome: `p${i}` }))
  const pasta = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'balcao-programas-')))
  const problemas = []
  try {
    for (const programa of programas) problemas.push(...(await conferir(programa, pasta)))
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true })
  }
  return { total: programas.length, problemas }
}

if (process.argv[1] === import.meta.filename) {
  const [quantos, semente] = process.argv.slice(2).map(Number)
  const { total, problemas } = await conferirProgramas(quantos, semente)
  for (const problema of problemas) console.log(problema)
  console.log(`${total} programas, ${problemas.length} com problema.`)
  if (problemas.length > 0) process.exitCode = 1
}
