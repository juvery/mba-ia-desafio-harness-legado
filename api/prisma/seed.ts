import { Prisma, PrismaClient, Role } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

// Identificadores fixos: é por eles que uma segunda subida reconhece os chamados que já criou.
const TICKET_IDS = {
  boleto: '5eed0000-0000-4000-8000-000000000001',
  perfil: '5eed0000-0000-4000-8000-000000000002',
  senha: '5eed0000-0000-4000-8000-000000000003',
}

/** Cria a conta ou, se ela já existe, devolve a senha e o papel originais. */
async function seedUser(name: string, email: string, password: string, role: Role) {
  const data = { name, passwordHash: await bcrypt.hash(password, 10), role }
  return prisma.user.upsert({ where: { email }, create: { email, ...data }, update: data })
}

/** Cria o chamado só se ele não existe: o que já foi feito nele continua como está. */
async function seedTicket(id: string, data: Omit<Prisma.TicketUncheckedCreateInput, 'id'>) {
  await prisma.ticket.upsert({ where: { id }, create: { id, ...data }, update: {} })
}

async function main() {
  const admin = await seedUser('Admin', 'admin@balcao.dev', 'Admin@123', 'admin')
  const agent = await seedUser('Ana Atendente', 'agente@balcao.dev', 'Agente@123', 'agent')
  const customer = await seedUser('Carlos Cliente', 'cliente@balcao.dev', 'Cliente@123', 'customer')

  await seedTicket(TICKET_IDS.boleto, {
    title: 'Não consigo emitir a segunda via do boleto',
    description: 'Quando clico em segunda via aparece uma tela em branco. Preciso pagar até sexta.',
    customerId: customer.id,
  })

  await seedTicket(TICKET_IDS.perfil, {
    title: 'Erro ao salvar o perfil',
    description: 'Ao alterar o telefone no perfil aparece a mensagem "erro inesperado".',
    status: 'in_progress',
    category: 'technical',
    priority: 'medium',
    triageStatus: 'done',
    customerId: customer.id,
    assigneeId: agent.id,
    replies: {
      create: [{ authorId: agent.id, body: 'Oi, Carlos! Já estamos olhando o problema.' }],
    },
  })

  await seedTicket(TICKET_IDS.senha, {
    title: 'Dúvida sobre troca de senha',
    description: 'Qual o tamanho mínimo de senha que o sistema aceita?',
    status: 'resolved',
    category: 'account',
    priority: 'low',
    triageStatus: 'done',
    customerId: customer.id,
    assigneeId: agent.id,
    replies: {
      create: [
        { authorId: agent.id, body: 'A senha precisa ter pelo menos 8 caracteres.' },
        { authorId: customer.id, body: 'Obrigado!' },
      ],
    },
  })

  console.log(`seed ok: ${admin.email}, ${agent.email}, ${customer.email}`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
