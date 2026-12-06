/**
 * Programos klaida su HTTP statuso kodu. Klaidų tvarkyklė (middleware/error.ts)
 * ją paverčia vieningu JSON atsakymu: { error: { code, message, details? } }
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, 'BAD_REQUEST', message, details);
export const unauthorized = (message = 'Reikia prisijungti') => new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'Neturite teisės atlikti šio veiksmo') => new AppError(403, 'FORBIDDEN', message);
export const notFound = (what = 'Įrašas') => new AppError(404, 'NOT_FOUND', `${what} nerastas`);
export const conflict = (message: string) => new AppError(409, 'CONFLICT', message);
export const tooMany = (message = 'Per daug užklausų, bandykite vėliau') => new AppError(429, 'TOO_MANY_REQUESTS', message);
