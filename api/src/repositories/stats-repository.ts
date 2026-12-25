import { prisma } from './prisma'
import type { TicketCategory, TicketPriority, TicketStatus } from '../domain/ticket'

interface TicketCounts {
  status: Partial<Record<TicketStatus, number>>
  category: Partial<Record<TicketCategory | 'untriaged', number>>
  priority: Partial<Record<TicketPriority | 'untriaged', number>>
}

export interface StatsRepository {
  countTickets(): Promise<TicketCounts>
}

export const statsRepository: StatsRepository = {
  async countTickets() {
    const [status, category, priority] = await Promise.all([
      prisma.ticket.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ['category'], _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ['priority'], _count: { _all: true } }),
    ])
    return {
      status: Object.fromEntries(status.map((row) => [row.status, row._count._all])),
      category: Object.fromEntries(category.map((row) => [row.category || 'untriaged', row._count._all])),
      priority: Object.fromEntries(priority.map((row) => [row.priority || 'untriaged', row._count._all])),
    }
  },
}
