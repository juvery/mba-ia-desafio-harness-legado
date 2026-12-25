import { expect, it } from 'vitest'
import type { Ticket } from '../domain/ticket'
import type { TicketUpdate } from '../repositories/ticket-repository'
import { createAiClient } from '../integrations/ai-client'
import { TriageService } from './triage-service'

it('tria o que está pendente e segue depois de uma falha', async () => {
  const pending = [
    { id: 't1', title: 'Teste [falha-ia]', description: 'qualquer' },
    { id: 't2', title: 'Fatura em dobro', description: 'Preciso disso urgente' },
  ] as Ticket[]
  const updates: Record<string, TicketUpdate> = {}
  const repository = {
    findPendingTriage: async () => pending,
    update: async (id: string, data: TicketUpdate) => {
      updates[id] = data
      return pending[0]
    },
  }

  await new TriageService(repository, createAiClient({ mode: 'fake' })).runOnce()

  expect(updates).toEqual({
    t1: { triageStatus: 'failed' },
    t2: { category: 'billing', priority: 'urgent', triageStatus: 'done' },
  })
})
