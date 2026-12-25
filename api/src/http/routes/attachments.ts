import path from 'node:path'
import { Router } from 'express'
import { asyncHandler } from '../errors'
import { Auth, currentUser } from '../middlewares/auth'
import type { Services } from '../../services'

export function attachmentRoutes({ attachments }: Services, { requireAuth }: Auth) {
  const router = Router()

  router.get(
    '/:id/download',
    requireAuth,
    asyncHandler(async (req, res) => {
      const { attachment, filePath } = await attachments.getForDownload(currentUser(req), req.params.id)
      const asciiName = attachment.originalName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')
      res.setHeader('Content-Type', attachment.mimeType)
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(attachment.originalName)}`,
      )
      // Com `root`, o Express só recusa pasta oculta dentro dela. Com caminho absoluto, uma cópia em
      // `.claude/worktrees/x` responderia 404 em todo download.
      res.sendFile(path.basename(filePath), { root: path.dirname(filePath) })
    }),
  )

  return router
}
