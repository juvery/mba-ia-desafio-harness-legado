// Lê a saída do tsc e junta a de vários projetos sem contar duas vezes o mesmo erro.

/** Um item por diagnóstico, com a mensagem inteira: as linhas recuadas continuam a anterior. */
export function lerDiagnosticos(saida) {
  const diagnosticos = []
  const gerais = []
  for (const linha of saida.split('\n')) {
    const partes = linha.match(/^(.+?)\((\d+),(\d+)\): error (TS\d+: .*)$/)
    if (partes) diagnosticos.push({ arquivo: partes[1], linha: Number(partes[2]), coluna: Number(partes[3]), mensagem: partes[4] })
    else if (/^error TS\d+/.test(linha)) gerais.push(linha)
    else if (/^\s+\S/.test(linha) && diagnosticos.length > 0) diagnosticos.at(-1).mensagem += `\n${linha}`
  }
  return { diagnosticos, gerais }
}

/**
 * Um arquivo pode estar em dois projetos, e cada um acusa o mesmo erro. Vale, para cada diagnóstico idêntico, o maior número
 * de vezes em que um projeto sozinho o acusou: a repetição entre projetos some, e a que é do código fica.
 */
export function unirDiagnosticos(projetos) {
  const unidos = new Map()
  for (const diagnosticos of projetos) {
    const doProjeto = Map.groupBy(diagnosticos, (d) => JSON.stringify([d.arquivo, d.linha, d.coluna, d.mensagem]))
    for (const [chave, iguais] of doProjeto) if (iguais.length > (unidos.get(chave)?.length ?? 0)) unidos.set(chave, iguais)
  }
  return [...unidos.values()].flat()
}
