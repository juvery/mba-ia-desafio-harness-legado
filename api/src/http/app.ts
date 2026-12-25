import express from 'express'
import cors from 'cors'
import { healthRoutes } from './routes/health'
import { authRoutes } from './routes/auth'
import { ticketRoutes } from './routes/tickets'
import { attachmentRoutes } from './routes/attachments'
import { statsRoutes } from './routes/stats'
import { errorHandler, notFoundHandler } from './errors'
import { createAuth } from './middlewares/auth'
import type { Services } from '../services'

export function createApp(services: Services, config: { webOrigin: string; jwtSecret: string }) {
  const app = express()
  const auth = createAuth(config.jwtSecret)

  app.use(cors({ origin: config.webOrigin }))
  app.use(express.json())

  app.use('/api/health', healthRoutes(services))
  app.use('/api/auth', authRoutes(services, auth))
  app.use('/api/tickets', ticketRoutes(services, auth))
  app.use('/api/attachments', attachmentRoutes(services, auth))
  app.use('/api/stats', statsRoutes(services, auth))

  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}
