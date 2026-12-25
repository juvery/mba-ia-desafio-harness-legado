export type ErrorCode =
  | 'forbidden'
  | 'unauthorized'
  | 'invalid_credentials'
  | 'validation_error'
  | 'not_found'
  | 'invalid_transition'
  | 'email_taken'
  | 'file_too_large'
  | 'unsupported_type'

/** Erro de regra de negócio. O status HTTP de cada código fica em `http/errors.ts`. */
export class DomainError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
  ) {
    super(message)
  }
}
