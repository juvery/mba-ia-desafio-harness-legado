export interface Attachment {
  id: string
  ticketId: string
  uploaderId: string
  originalName: string
  storedName: string
  mimeType: string
  sizeBytes: number
  createdAt: Date
}

/** Arquivo recebido, sem nada de quem o recebeu (Express, multer). */
export interface UploadedFile {
  name: string
  mimeType: string
  sizeBytes: number
  content: Buffer
}
