import { Router } from 'express';
import { idParam, parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import * as teams from '../services/team.service';

export const invitationsRouter = Router();

invitationsRouter.use(authenticate);

invitationsRouter.post('/:id/accept', async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await teams.respondInvitation(currentUser(req).id, id, true));
});

invitationsRouter.post('/:id/decline', async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await teams.respondInvitation(currentUser(req).id, id, false));
});

invitationsRouter.post('/:id/cancel', async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await teams.cancelInvitation(currentUser(req).id, id));
});
