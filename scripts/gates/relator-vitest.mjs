// Relator do Vitest para a G3: grava, em GATES_SAIDA, uma falha por arquivo.
// Inclui erro fora de teste (promessa rejeitada, arquivo que não carrega), que o relator json padrão não atribui a arquivo.
import fs from 'node:fs'

export default class RelatorDosGates {
  onTestRunEnd(modulos, errosSoltos) {
    const falhas = []
    let testes = 0
    for (const modulo of modulos) {
      testes += [...modulo.children.allTests()].length
      const ruins = [...modulo.children.allTests('failed')]
      const erros = [...modulo.errors(), ...[...modulo.children.allSuites()].flatMap((s) => s.errors())]
      if (ruins.length > 0) falhas.push({ arquivo: modulo.moduleId, detalhe: `${ruins.length} teste(s) falhando: ${ruins[0].fullName}` })
      else if (erros.length > 0 || modulo.state() === 'failed') falhas.push({ arquivo: modulo.moduleId, detalhe: erros[0]?.message ?? 'o arquivo não rodou' })
    }
    for (const erro of errosSoltos) {
      const arquivo = erro.VITEST_TEST_PATH ?? modulos.find((m) => erro.stack?.includes(m.moduleId))?.moduleId
      falhas.push({ arquivo, detalhe: `erro fora de teste: ${erro.message}` })
    }
    fs.writeFileSync(process.env.GATES_SAIDA, JSON.stringify({ testes, falhas }))
  }
}
