import type { StatsRepository } from '../repositories/stats-repository'

export class StatsService {
  constructor(private stats: StatsRepository) {}

  async summary() {
    const { status, category, priority } = await this.stats.countTickets()
    return {
      byStatus: { open: 0, in_progress: 0, resolved: 0, ...status },
      byCategory: { billing: 0, technical: 0, account: 0, other: 0, untriaged: 0, ...category },
      byPriority: { low: 0, medium: 0, high: 0, urgent: 0, untriaged: 0, ...priority },
    }
  }
}
