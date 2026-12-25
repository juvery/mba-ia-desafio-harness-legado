// Relator do Vitest para a G3: grava, em GATES_SAIDA, cada teste que falhou ou que não rodou.
// Inclui erro fora de teste (promessa rejeitada, arquivo que não carrega), que o relator json padrão não atribui a arquivo.
import fs from 'node:fs'

const primeiraLinha = (erro) => String(erro?.message ?? 'sem mensagem').split('\n')[0]

export default class RelatorDosGates {
  onTestRunEnd(modulos, errosSoltos) {
    const falhas = []
    let testes = 0
    for (const modulo of modulos) {
      testes += [...modulo.children.allTests()].length
      const ruins = [...modulo.children.allTests('failed')]
      const erros = [...modulo.errors(), ...[...modulo.children.allSuites()].flatMap((s) => s.errors())]
      for (const teste of ruins) {
        const erro = teste.result().errors?.[0]
        const linha = erro?.stacks?.find((s) => s.file === modulo.moduleId)?.line
        falhas.push({ arquivo: modulo.moduleId, linha, detalhe: `falhou: ${teste.fullName} (${primeiraLinha(erro)})` })
      }
      for (const erro of erros) falhas.push({ arquivo: modulo.moduleId, detalhe: primeiraLinha(erro) })
      // Teste pulado não prova nada. Quando é a preparação que falha, o erro dela já está na lista.
      if (erros.length === 0) for (const teste of modulo.children.allTests('skipped')) falhas.push({ arquivo: modulo.moduleId, detalhe: `não rodou: ${teste.fullName}` })
      if (modulo.state() === 'failed' && ruins.length + erros.length === 0) falhas.push({ arquivo: modulo.moduleId, detalhe: 'o arquivo não rodou' })
    }
    for (const erro of errosSoltos) {
      const arquivo = erro.VITEST_TEST_PATH ?? modulos.find((m) => erro.stack?.includes(m.moduleId))?.moduleId
      falhas.push({ arquivo, detalhe: `erro fora de teste: ${erro.message}` })
    }
    fs.writeFileSync(process.env.GATES_SAIDA, JSON.stringify({ testes, falhas }))
  }
}
