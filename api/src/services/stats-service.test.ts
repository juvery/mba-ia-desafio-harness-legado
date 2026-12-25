import { expect, it } from 'vitest'
import { StatsService } from './stats-service'

it('completa com zero o que não tem chamado', async () => {
  const service = new StatsService({
    countTickets: async () => ({ status: { open: 2 }, category: { billing: 1, untriaged: 1 }, priority: { untriaged: 2 } }),
  })
  expect(await service.summary()).toEqual({
    byStatus: { open: 2, in_progress: 0, resolved: 0 },
    byCategory: { billing: 1, technical: 0, account: 0, other: 0, untriaged: 1 },
    byPriority: { low: 0, medium: 0, high: 0, urgent: 0, untriaged: 2 },
  })
})
