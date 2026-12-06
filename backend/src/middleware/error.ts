import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `Maršrutas ${req.method} ${req.path} nerastas` } });
};

/** Vieninga klaidų tvarkyklė: visos klaidos grąžinamos formatu { error: { code, message, details? } } */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  if (err instanceof mongoose.Error.CastError) {
    res.status(400).json({ error: { code: 'BAD_ID', message: `Neteisingas identifikatorius: ${err.value}` } });
    return;
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message }));
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Neteisingi duomenys', details } });
    return;
  }
  if (err?.code === 11000) {
    res.status(409).json({
      error: { code: 'DUPLICATE', message: 'Toks įrašas jau egzistuoja', details: err.keyValue },
    });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'BAD_JSON', message: 'Neteisingas JSON' } });
    return;
  }
  logger.error('Netikėta klaida', err);
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Serverio klaida' } });
};
