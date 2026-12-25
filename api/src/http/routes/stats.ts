import { Router } from 'express'
import { asyncHandler } from '../errors'
import { Auth, requireRole } from '../middlewares/auth'
import type { Services } from '../../services'

export function statsRoutes({ stats }: Services, { requireAuth }: Auth) {
  const router = Router()

  router.get(
    '/',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (_req, res) => {
      res.json(await stats.summary())
    }),
  )

  return router
}
