import { env } from './config/env'
import { createAiClient } from './integrations/ai-client'
import { attachmentRepository } from './repositories/attachment-repository'
import { healthRepository } from './repositories/health-repository'
import { replyRepository } from './repositories/reply-repository'
import { statsRepository } from './repositories/stats-repository'
import { ticketRepository } from './repositories/ticket-repository'
import { userRepository } from './repositories/user-repository'
import type { Services } from './services'
import { AttachmentService } from './services/attachment-service'
import { AuthService } from './services/auth-service'
import { HealthService } from './services/health-service'
import { StatsService } from './services/stats-service'
import { SuggestionService } from './services/suggestion-service'
import { TicketService } from './services/ticket-service'
import { TriageService } from './services/triage-service'

// Único lugar que conhece todas as camadas: liga configuração, repositórios, IA e serviços.
const ai = createAiClient(env.ai)
const tickets = new TicketService(ticketRepository, replyRepository)

export const services: Services = {
  attachments: new AttachmentService(attachmentRepository, tickets, env.uploadDir),
  auth: new AuthService(userRepository),
  health: new HealthService(healthRepository),
  stats: new StatsService(statsRepository),
  suggestions: new SuggestionService(tickets, userRepository, ai),
  tickets,
}

export const triage = new TriageService(ticketRepository, ai)
