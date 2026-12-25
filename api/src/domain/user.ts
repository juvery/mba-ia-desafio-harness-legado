export type Role = 'customer' | 'agent' | 'admin'

export interface User {
  id: string
  name: string
  email: string
  passwordHash: string
  role: Role
  createdAt: Date
}

/** Usuário da requisição, como vem no token. */
export interface CurrentUser {
  id: string
  role: Role
}
