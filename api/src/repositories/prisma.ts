import { PrismaClient } from '@prisma/client'
import { env } from '../config/env'

export const prisma = new PrismaClient({
  datasources: { db: { url: env.databaseUrl } },
  log: env.nodeEnv === 'development' ? ['warn', 'error'] : ['error'],
})
