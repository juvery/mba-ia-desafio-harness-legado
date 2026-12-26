// Responde às perguntas que o texto do código não responde: que módulo um import carrega, onde o ambiente é lido, por onde o
// cliente do Prisma entra num arquivo e em que lugares não dá para saber. Para isso parte de onde o process, o import.meta, o
// require e o cliente nascem e segue cada um por onde ele for (fluxo.mjs).
import ts from 'typescript'
import { naoLeva } from './fluxo.mjs'
import { ehAcesso, limpar, percorrer } from './sintaxe.mjs'
import { DUVIDA_DO_AS, ehFuncao } from './valor.mjs'
import { abrirProjeto, calcularValores } from './valores.mjs'

export const linhaDe = (fonte, no) => fonte.getLineAndCharacterOfPosition(no.getStart(fonte)).line + 1

// O que se segue e o que cada propriedade dele dá: outra coisa a seguir, `env`, que é a leitura do ambiente, ou nada. O `*`
// vale para as que não estão na lista.
const PROPRIEDADES = {
  global: { process: 'process', require: 'require', module: 'module', globalThis: 'global', global: 'global', window: 'global', self: 'global' },
  process: { default: 'process', env: 'env', getBuiltinModule: 'require', mainModule: 'module' },
  meta: { env: 'env', glob: 'glob', resolve: 'resolve' },
  require: { resolve: 'resolve', main: 'module', cache: 'modulos' },
  module: { require: 'require', parent: 'module', children: 'modulos' },
  modulos: { '*': 'module' },
  Module: { default: 'Module', Module: 'Module', createRequire: 'createRequire' },
  Prisma: { default: 'Prisma', PrismaClient: 'PrismaClient' },
  cliente: { $extends: '$extends', $transaction: '$transaction', '*': 'consulta' },
  consulta: { '*': 'consulta' },
}
const SOLTOS = { process: 'process', require: 'require', module: 'module', globalThis: 'global', global: 'global', window: 'global', self: 'global' }
const MODULOS = { process: 'process', 'node:process': 'process', module: 'Module', 'node:module': 'Module', '@prisma/client': 'Prisma' }
// O que se ganha ao chamar.
const CHAMADAS = { createRequire: 'require', PrismaClient: 'cliente', $extends: 'cliente' }

// Quem tem um destes na mão carrega o módulo que quiser. Deles só se aceita ler estas propriedades, além das que se seguem.
const CARREGADORES = ['require', 'module', 'modulos', 'Module', 'createRequire', 'resolve', 'glob']
const INOFENSIVAS = new Set(['exports', 'id', 'filename', 'path', 'paths', 'loaded', 'builtinModules', 'isBuiltin', 'length', 'name', 'then', 'catch', 'finally', 'call', 'apply', 'bind'])
// O cliente e o que leva a ele: com qualquer um destes, outro arquivo fala com o banco.
const DO_PRISMA = ['PrismaClient', 'cliente', 'consulta', '$extends', '$transaction']
const AMBIENTES = { process: ['process', 'global'], meta: ['meta'] }

const SEM_NOME = 'não dá para saber que módulo isto carrega: escreva o nome no import ou declare o tipo com os nomes possíveis'
const COM_ASSERCAO = 'não dá para saber que módulo isto carrega: o nome passa por um `as`, que não prova nada. Compare-o com os nomes possíveis'
const PERDIDO = {
  process: 'daqui em diante não dá para saber se process.env é lido: passe só o valor de que o código precisa, e não o process',
  global: 'não dá para saber que propriedade do objeto global isto lê: escreva o nome dela',
  meta: 'daqui em diante não dá para saber se import.meta.env é lido: passe só o valor de que o código precisa, e não o import.meta',
  carregador: 'daqui em diante não dá para saber que módulos isto carrega: use import com o nome do módulo, e não require ou module',
}

// O projeto inteiro leva um ou dois segundos. Um código que passe disto reprova, com aviso, em vez de prender o commit.
const PRAZO_EM_SEGUNDOS = 60

export function analisar(raiz, arquivos, segundos = PRAZO_EM_SEGUNDOS) {
  const fim = performance.now() + segundos * 1000
  const vigiar = () => {
    if (performance.now() > fim) throw new Error(`a análise passou de ${segundos} s. Procure, no que mudou, uma expressão enorme ou um objeto com process, require ou Prisma que muitas funções leem e alteram`)
  }
  const projeto = abrirProjeto(raiz, arquivos)
  // Que arquivo um import(x) carrega depende do valor de x, e o que um arquivo recebe depende de quem o carrega. Começa pelos
  // nomes escritos ali mesmo e repete até não achar arquivo novo.
  const carregados = new Map()
  /** Guarda os arquivos que cada chamada carrega e diz se algum é novo. */
  function anotar(cargas) {
    let achou = false
    for (const { chamada, nomes } of cargas) {
      const antes = carregados.get(chamada) ?? []
      const novos = nomes.map((nome) => nome && projeto.arquivoDe(chamada, nome)).filter((arquivo) => !antes.includes(arquivo))
      if (!novos.some(Boolean)) continue
      carregados.set(chamada, [...antes, ...novos])
      achou = true
    }
    return achou
  }
  const chamadas = [...projeto.indice.carregamentos, ...(projeto.indice.soltos.get('require') ?? []).map((no) => no.parent)]
  const comNome = chamadas.filter((no) => ts.isCallExpression(no) && no.arguments[0] && ts.isStringLiteralLike(no.arguments[0]))
  anotar(comNome.map((chamada) => ({ chamada, nomes: [chamada.arguments[0].text] })))
  for (;;) {
    vigiar()
    const valores = calcularValores(projeto, carregados, vigiar)
    const achados = rastrear(projeto, valores, arquivos.map(projeto.fonteDe))
    if (!anotar(achados.cargas)) return { fonteDe: projeto.fonteDe, ...responder(projeto, valores, achados) }
  }
}

function rastrear({ indice }, { fluxo, valoresDe, textosDe }, fontes) {
  const destinos = [] // cada expressão que diz que módulo carregar
  const recursos = [] // cada nome que não carrega nada na hora: require.resolve('x') e new URL('./logo.svg', import.meta.url)
  const cargas = [] // cada chamada que devolve o módulo carregado, e os nomes dele
  const leituras = [] // onde o `env` é lido, e de quem
  const perdidos = [] // onde não dá mais para seguir, e o quê
  const entradas = [] // onde o cliente do Prisma chega a um arquivo

  const vistos = new Map()
  const fila = []
  /** Anota que `no` vale algo que se segue, e que ele veio de `de`. */
  function seguir(no, oque, de = no) {
    if (de.getSourceFile() !== no.getSourceFile() && DO_PRISMA.includes(oque)) entradas.push(no)
    if (!vistos.has(oque)) vistos.set(oque, new Set())
    if (vistos.get(oque).has(no)) return
    vistos.get(oque).add(no)
    // O pacote inteiro ainda não é o cliente: a classe só chega a outro arquivo quando sai dele ali.
    fila.push({ no, oque, de: oque === 'Prisma' ? de : no })
  }
  const continuar = ({ segue, usos }, oque, de) => {
    for (const no of segue) seguir(no, oque, de)
    for (const uso of usos) usado(uso, oque, de)
  }

  function usado(uso, oque, de) {
    const [[nome, no]] = Object.entries(uso)
    if (nome === 'chamada') return chamado(no, oque)
    if (nome === 'leitura') return fluxo.chavesDaLeitura(no).forEach((chave) => achado(no, daPropriedade(oque, chave), oque, fluxo.depoisDaLeitura, de))
    // Em `[a, process.env] = x` o nó também é uma posição da lista, mas o que conta é a propriedade em que se escreve.
    if (nome === 'escrita') return fluxo.chavesDaEscrita(no).forEach((chave) => achado(no, daPropriedade(oque, chave), oque))
    // spyOn(process, 'exit') só chega ao exit.
    if (nome === 'citado') return fluxo.chavesCitadas(no).some((chave) => daPropriedade(oque, chave)) ? perdidos.push({ no, oque }) : undefined
    if (nome === 'copia' && PROPRIEDADES[oque]?.env) return leituras.push({ no, oque })
    // class Cliente extends PrismaClient {}
    if (oque === 'PrismaClient' && ts.isExpressionWithTypeArguments(no)) return continuar(fluxo.aPartirDaClasse(ts.findAncestor(no, ts.isClassLike)), oque, de)
    // Imprimir o require ou o module não carrega nada.
    return nome === 'fuga' || nome === 'entregue' || nome === 'derivada' || (nome === 'lido' && !CARREGADORES.includes(oque)) ? perdidos.push({ no, oque }) : undefined
  }

  /** O que há na propriedade: algo a seguir, `env`, `perdido`, quando não dá para saber, ou nada que interesse. */
  function daPropriedade(oque, chave) {
    const tabela = PROPRIEDADES[oque] ?? {}
    if (Object.hasOwn(tabela, chave) || tabela['*']) return tabela[chave] ?? tabela['*']
    return chave === undefined || (CARREGADORES.includes(oque) && !INOFENSIVAS.has(chave)) ? 'perdido' : undefined
  }
  /** Sem `depois`, o que há ali não segue adiante: quem escreve numa propriedade não leva o que havia nela. */
  function achado(no, oQueHa, oque, depois, de = no) {
    // typeof globalThis[nome] só pergunta se existe.
    if (oQueHa === 'perdido' && ehAcesso(no) && naoLeva(no)) return
    if (oQueHa === 'env') leituras.push({ no, oque })
    else if (oQueHa === 'perdido') perdidos.push({ no, oque })
    else if (oQueHa && depois) continuar(depois(no), oQueHa, de)
  }

  function chamado(no, oque) {
    const [primeiro] = no.arguments ?? []
    if (CHAMADAS[oque]) seguir(no, CHAMADAS[oque])
    // prisma.$transaction(f) dá a f outro cliente.
    else if (primeiro && oque === '$transaction') for (const f of valoresDe(primeiro).filter(ehFuncao)) continuar(fluxo.aPartirDoArgumento(f.no, no), 'cliente', no)
    else if (primeiro && oque === 'glob') destinos.push(...listaEscrita(primeiro))
    // require.resolve só dá o caminho: se o nome não é conhecido, quem o carregar é que fica em dúvida.
    else if (primeiro && oque === 'resolve') recursos.push(primeiro)
    else if (primeiro && oque === 'require') carregado(no)
  }
  /** `import(x)`, `require(x)`: o módulo que se ganha também pode ser um dos que se seguem. */
  function carregado(chamada) {
    const nomes = textosDe(chamada.arguments[0])
    destinos.push(chamada.arguments[0])
    cargas.push({ chamada, nomes })
    for (const nome of nomes) if (Object.hasOwn(MODULOS, nome)) seguir(chamada, MODULOS[nome])
  }
  /** import.meta.glob recebe um texto ou uma lista deles. */
  function listaEscrita(no) {
    const listas = valoresDe(no).filter((v) => v.no?.elements)
    return listas.length > 0 ? listas.flatMap((v) => [...v.no.elements]) : [no]
  }

  // De onde cada um nasce.
  const doModulo = (especificador) => (ts.isStringLiteralLike(especificador) && Object.hasOwn(MODULOS, especificador.text) ? MODULOS[especificador.text] : undefined)
  /** Um nome que o import ou o export traz de um dos módulos que se seguem. Sem `nome`, ele é o módulo inteiro. */
  const importado = (d, nome, oque) => achado(d, nome === undefined ? oque : daPropriedade(oque, nome), oque, fluxo.aPartirDoNome)

  function origem(no) {
    if ((ts.isImportDeclaration(no) || ts.isExportDeclaration(no)) && no.moduleSpecifier) {
      destinos.push(no.moduleSpecifier)
      const oque = doModulo(no.moduleSpecifier)
      const nomes = no.importClause?.namedBindings ?? no.exportClause
      if (oque && no.importClause?.name) importado(no.importClause, 'default', oque)
      if (oque && nomes?.elements) for (const e of nomes.elements) importado(e, (e.propertyName ?? e.name).text, oque)
      else if (oque && nomes) importado(nomes, undefined, oque)
      // export * from 'node:process' passa o env adiante.
      if (oque && ts.isExportDeclaration(no) && !nomes?.elements && PROPRIEDADES[oque].env) leituras.push({ no, oque })
    } else if (ts.isImportEqualsDeclaration(no) && ts.isExternalModuleReference(no.moduleReference)) {
      destinos.push(no.moduleReference.expression)
      const oque = doModulo(no.moduleReference.expression)
      if (oque) importado(no, undefined, oque)
    } else if (ts.isImportTypeNode(no) && ts.isLiteralTypeNode(no.argument)) destinos.push(no.argument.literal)
    // typeof process.env, numa posição de tipo
    else if (ts.isQualifiedName(no) && no.right.text === 'env' && ts.isIdentifier(no.left) && no.left.text === 'process' && indice.ehSolto(no.left)) leituras.push({ no, oque: 'process' })
    else if (ts.isNewExpression(no) && no.expression.getText() === 'URL' && no.arguments?.[1]?.getText() === 'import.meta.url') recursos.push(no.arguments[0])
  }
  for (const fonte of fontes) percorrer(fonte, origem)
  for (const [nome, oque] of Object.entries(SOLTOS)) for (const no of indice.soltos.get(nome) ?? []) seguir(no, oque)
  for (const no of indice.metas) seguir(no, 'meta')
  for (const chamada of indice.carregamentos) if (chamada.arguments.length > 0) carregado(chamada)

  for (const { no, oque, de } of fila) continuar(fluxo.passo(no), oque, de)
  return { destinos, recursos, cargas, leituras, perdidos, entradas }
}

function responder({ indice }, { valoresDe, textosDe }, { destinos, recursos, leituras, perdidos, entradas }) {
  /** Os nós achados no arquivo. O mesmo lugar pode ser alcançado por mais de um caminho, e conta uma vez só. */
  const porArquivo = (nos) => {
    const grupos = Map.groupBy(new Set(nos), (no) => no.getSourceFile())
    return (fonte) => grupos.get(fonte) ?? []
  }
  const de = (achados, quais) => porArquivo(achados.filter(({ oque }) => quais.includes(oque)).map(({ no }) => no))
  const destinosDe = porArquivo(destinos)
  const recursosDe = porArquivo(recursos)
  const entradasDe = porArquivo(entradas)
  const leiturasDe = { process: de(leituras, ['process']), meta: de(leituras, ['meta']) }
  const perdidosDe = { process: de(perdidos, ['process']), global: de(perdidos, ['global']), meta: de(perdidos, ['meta']), carregador: de(perdidos, CARREGADORES) }

  /** Módulos que o arquivo carrega, com a linha de cada um. O que não dá para saber sai em `duvidas`. */
  function especificadores(fonte) {
    const achados = [...destinosDe(fonte), ...recursosDe(fonte)].flatMap((no) => textosDe(no).filter((t) => t !== undefined).map((texto) => ({ texto, linha: linhaDe(fonte, no) })))
    const linhaDaPosicao = (posicao) => fonte.getLineAndCharacterOfPosition(posicao).line + 1
    achados.push(...fonte.typeReferenceDirectives.map((d) => ({ texto: d.fileName, linha: linhaDaPosicao(d.pos) })))
    achados.push(...fonte.referencedFiles.map((d) => ({ texto: d.fileName.startsWith('.') ? d.fileName : `./${d.fileName}`, linha: linhaDaPosicao(d.pos) })))
    return achados
  }

  /** Linhas em que o arquivo chega ao `env` de `process` ou de import.meta (`meta`). */
  const leiturasDoAmbiente = (fonte, ambiente) => leiturasDe[ambiente](fonte).map((no) => linhaDe(fonte, no))

  /** Linhas por onde o cliente do Prisma chega ao arquivo: o import, a chamada que o devolve, o parâmetro que o recebe… */
  const entradasDoPrisma = (fonte) => entradasDe(fonte).map((no) => {
    const nome = limpar(no)
    const declaracao = ts.isIdentifier(nome) && indice.simboloDe(nome)?.declarations?.find((d) => d.getSourceFile() === fonte)
    return linhaDe(fonte, (declaracao && ts.findAncestor(declaracao, ts.isImportDeclaration)?.moduleSpecifier) || declaracao || nome)
  })

  /**
   * Lugares em que o código esconde o que as regras precisam ver: `sobre` diz se é um `modulo` ou o `ambiente`. O segundo
   * parâmetro fica de fora onde ler o ambiente é permitido.
   */
  function duvidas(fonte, ambiente) {
    const semNome = destinosDe(fonte).filter((no) => textosDe(no).includes(undefined))
    const semRastro = [...(AMBIENTES[ambiente] ?? []), 'carregador'].flatMap((oque) => perdidosDe[oque](fonte)
      // O objeto global inteiro vai para muitas funções de teste, e dele só conta a propriedade de nome desconhecido.
      .filter((no) => oque !== 'global' || !ts.isCallExpression(no)).map((no) => ({ no, sobre: oque === 'carregador' ? 'modulo' : 'ambiente', detalhe: PERDIDO[oque] })))
    return [...semNome.map((no) => ({ no, sobre: 'modulo', detalhe: valoresDe(no).includes(DUVIDA_DO_AS) ? COM_ASSERCAO : SEM_NOME })), ...semRastro].map(({ no, ...duvida }) => ({ ...duvida, linha: linhaDe(fonte, no) }))
  }

  return { especificadores, leiturasDoAmbiente, entradasDoPrisma, duvidas }
}
