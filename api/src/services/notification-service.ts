import { formatTicketRef, Ticket } from '../domain/ticket'

export function notifyAssignee(ticket: Pick<Ticket, 'id' | 'title'>, assigneeId: string) {
  console.log(`[notificacao] chamado ${formatTicketRef(ticket)} atribuido para ${assigneeId}`)
}
