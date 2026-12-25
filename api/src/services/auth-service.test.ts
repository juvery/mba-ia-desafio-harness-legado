import { describe, expect, it } from 'vitest'
import type { User } from '../domain/user'
import { AuthService } from './auth-service'
import type { NewUser, UserRepository } from '../repositories/user-repository'

class FakeUserRepository implements UserRepository {
  users: User[] = []

  async findById(id: string) {
    return this.users.find((u) => u.id === id) || null
  }

  async findByEmail(email: string) {
    return this.users.find((u) => u.email === email) || null
  }

  async create(data: NewUser) {
    const user: User = { id: `u${this.users.length + 1}`, role: 'customer', createdAt: new Date(), ...data }
    this.users.push(user)
    return user
  }
}

const maria = { name: 'Maria', email: 'maria@x.com', password: '12345678' }

describe('AuthService', () => {
  it('cadastra cliente sem expor o hash', async () => {
    const service = new AuthService(new FakeUserRepository())
    expect(await service.register(maria)).toEqual({ id: 'u1', name: 'Maria', email: 'maria@x.com', role: 'customer' })
  })

  it('valida os dados do cadastro e do login', async () => {
    const service = new AuthService(new FakeUserRepository())
    await expect(service.register({ ...maria, password: '1234567' })).rejects.toMatchObject({ code: 'validation_error' })
    await expect(service.login({})).rejects.toMatchObject({ code: 'validation_error' })
  })

  it('recusa e-mail repetido', async () => {
    const service = new AuthService(new FakeUserRepository())
    await service.register(maria)
    await expect(service.register({ ...maria, name: 'Outra' })).rejects.toMatchObject({ code: 'email_taken' })
  })

  it('faz login com a senha certa e recusa a errada', async () => {
    const service = new AuthService(new FakeUserRepository())
    await service.register(maria)
    const user = await service.login({ email: 'maria@x.com', password: '12345678' })
    expect(user.email).toBe('maria@x.com')
    await expect(service.login({ email: 'maria@x.com', password: 'errada123' })).rejects.toMatchObject({ code: 'invalid_credentials' })
  })

  it('usuário do token que não existe mais não está autorizado', async () => {
    const service = new AuthService(new FakeUserRepository())
    await expect(service.getUser('sumiu')).rejects.toMatchObject({ code: 'unauthorized' })
  })
})
