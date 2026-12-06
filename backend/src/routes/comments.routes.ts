import { Router } from 'express';
import { z } from 'zod';
import { idParam, objectId, paged, pagination, parse } from '../lib/validate';
import { authenticate, optionalAuth, viewerOf } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import * as comments from '../services/comment.service';

export const commentsRouter = Router();

const target = z.object({ targetType: z.enum(['tournament', 'match']), targetId: objectId });

commentsRouter.get('/', optionalAuth, async (req, res) => {
  const q = parse(pagination.merge(target), req.query);
  const { items, total, canComment, policy } = await comments.listComments(q.targetType, q.targetId, viewerOf(req), q.page, q.limit);
  res.json({ ...paged(items, total, q.page, q.limit), canComment, policy });
});

commentsRouter.get('/:id/replies', optionalAuth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await comments.listReplies(id, viewerOf(req)));
});

// Apsauga nuo šlamšto: ne daugiau 20 komentarų per minutę vienam vartotojui
commentsRouter.post('/', authenticate, rateLimit({ prefix: 'comment', limit: 20, windowSec: 60, by: 'user' }), async (req, res) => {
  const body = parse(target.extend({ text: z.string().trim().min(1).max(1000), parentId: objectId.optional() }), req.body);
  res.status(201).json(await comments.createComment(viewerOf(req), body));
});

commentsRouter.delete('/:id', authenticate, async (req, res) => {
  const { id } = parse(idParam, req.params);
  await comments.deleteComment(viewerOf(req), id);
  res.status(204).end();
});
