import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { Attachment, UploadedFile } from '../domain/attachment'
import { DomainError } from '../domain/errors'
import type { Ticket } from '../domain/ticket'
import type { CurrentUser } from '../domain/user'
import type { AttachmentRepository, NewAttachment } from '../repositories/attachment-repository'
import { AttachmentService } from './attachment-service'

const ticket = { id: 't1', customerId: 'c1' } as Ticket

const fakeTicketService = {
  async getById(user: CurrentUser, id: string) {
    if (id !== ticket.id || (user.role === 'customer' && user.id !== ticket.customerId)) {
      throw new DomainError('not_found', 'Chamado não encontrado')
    }
    return ticket
  },
}

class FakeAttachmentRepository implements AttachmentRepository {
  items: Attachment[] = []

  async create(data: NewAttachment) {
    const attachment = { id: `att${this.items.length + 1}`, createdAt: new Date(), ...data }
    this.items.push(attachment)
    return attachment
  }

  async findById(id: string) {
    return this.items.find((a) => a.id === id) || null
  }
}

const owner: CurrentUser = { id: 'c1', role: 'customer' }
const intruder: CurrentUser = { id: 'c2', role: 'customer' }

function file(changes: Partial<UploadedFile> = {}): UploadedFile {
  return { name: 'a.txt', mimeType: 'text/plain', sizeBytes: 3, content: Buffer.from('oi!'), ...changes }
}

describe('AttachmentService', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'balcao-anexos-'))
  const service = new AttachmentService(new FakeAttachmentRepository(), fakeTicketService, dir)

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('exige arquivo', async () => {
    await expect(service.upload(owner, 't1', undefined)).rejects.toMatchObject({ code: 'validation_error' })
  })

  it('recusa arquivo maior que 5 MB', async () => {
    await expect(service.upload(owner, 't1', file({ sizeBytes: 5 * 1024 * 1024 + 1 }))).rejects.toMatchObject({ code: 'file_too_large' })
  })

  it('recusa tipo não suportado', async () => {
    await expect(service.upload(owner, 't1', file({ mimeType: 'image/gif' }))).rejects.toMatchObject({ code: 'unsupported_type' })
  })

  it('não deixa outro cliente enviar, nem conta o que há de errado no arquivo', async () => {
    await expect(service.upload(intruder, 't1', undefined)).rejects.toMatchObject({ code: 'not_found' })
  })

  it('grava na pasta recebida e devolve o mesmo caminho no download', async () => {
    const saved = await service.upload(owner, 't1', file())
    const { filePath } = await service.getForDownload(owner, saved.id)
    expect(path.dirname(filePath)).toBe(dir)
    expect(fs.readFileSync(filePath, 'utf8')).toBe('oi!')
    await expect(service.getForDownload(intruder, saved.id)).rejects.toMatchObject({ code: 'not_found', message: 'Anexo não encontrado' })
  })
})
