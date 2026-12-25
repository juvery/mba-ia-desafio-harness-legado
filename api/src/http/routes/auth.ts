import { Router } from 'express'
import { asyncHandler } from '../errors'
import { Auth, currentUser } from '../middlewares/auth'
import type { Services } from '../../services'

export function authRoutes({ auth: service }: Services, { requireAuth, signToken }: Auth) {
  const router = Router()

  router.post(
    '/register',
    asyncHandler(async (req, res) => {
      res.status(201).json(await service.register(req.body))
    }),
  )

  router.post(
    '/login',
    asyncHandler(async (req, res) => {
      const user = await service.login(req.body)
      res.json({ token: signToken(user), user })
    }),
  )

  router.get(
    '/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json(await service.getUser(currentUser(req).id))
    }),
  )

  return router
}
