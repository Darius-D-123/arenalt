import { z, type ZodTypeAny } from 'zod';
import { Types } from 'mongoose';
import { badRequest } from './errors';

/** Patikrina duomenis pagal zod schemą; klaidos atveju – 400 su laukų sąrašu */
export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw badRequest('Neteisingi duomenys', details);
  }
  return result.data;
}

export const objectId = z
  .string()
  .refine((v) => Types.ObjectId.isValid(v), { message: 'Neteisingas ID' });

export const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export function paged<T>(items: T[], total: number, page: number, limit: number) {
  return { items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
}

export const idParam = z.object({ id: objectId });
