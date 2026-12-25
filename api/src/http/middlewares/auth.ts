import { NextFunction, Request, RequestHandler, Response } from 'express'
import jwt from 'jsonwebtoken'
import { CurrentUser, Role } from '../../domain/user'

const users = new WeakMap<Request, CurrentUser>()

/** Usuário autenticado da requisição. Só existe depois de `requireAuth`. */
export function currentUser(req: Request): CurrentUser {
  const user = users.get(req)
  if (!user) throw new Error('currentUser chamado em rota sem requireAuth')
  return user
}

export interface Auth {
  signToken(user: CurrentUser): string
  requireAuth: RequestHandler
}

export function createAuth(secret: string): Auth {
  return {
    signToken(user) {
      return jwt.sign({ sub: user.id, role: user.role }, secret, { expiresIn: '8h' })
    },

    requireAuth(req: Request, res: Response, next: NextFunction) {
      const header = req.headers.authorization
      if (!header || !header.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'unauthorized', message: 'Token ausente' })
      }
      try {
        const payload = jwt.verify(header.slice(7), secret) as { sub: string; role: Role }
        users.set(req, { id: payload.sub, role: payload.role })
        next()
      } catch {
        return res.status(401).json({ error: 'unauthorized', message: 'Token inválido' })
      }
    },
  }
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, res, next) => {
    if (!roles.includes(currentUser(req).role)) {
      return res.status(403).json({ error: 'forbidden', message: 'Sem permissão' })
    }
    next()
  }
}
