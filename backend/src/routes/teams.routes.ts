import { Router } from 'express';
import { z } from 'zod';
import { REGIONS } from '../models/common';
import { objectId, paged, pagination, parse } from '../lib/validate';
import { authenticate, currentUser, optionalAuth } from '../middleware/auth';
import * as teams from '../services/team.service';
import { listTeamMatches } from '../services/match.service';

export const teamsRouter = Router();

const listSchema = pagination.extend({
  game: z.string().optional(),
  region: z.enum(REGIONS).optional(),
  recruiting: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  q: z.string().max(60).optional(),
});

teamsRouter.get('/', async (req, res) => {
  const q = parse(listSchema, req.query);
  const { items, total } = await teams.listTeams(q);
  res.json(paged(items, total, q.page, q.limit));
});

const createSchema = z.object({
  name: z.string().min(3).max(40),
  tag: z
    .string()
    .min(2)
    .max(5)
    .regex(/^[a-zA-Z0-9]+$/, 'Tik raidės ir skaičiai'),
  gameId: objectId,
  description: z.string().max(1000).optional(),
  region: z.enum(REGIONS).optional(),
});

teamsRouter.post('/', authenticate, async (req, res) => {
  res.status(201).json(await teams.createTeam(currentUser(req).id, parse(createSchema, req.body)));
});

teamsRouter.get('/:slug', optionalAuth, async (req, res) => {
  res.json(await teams.getTeam(String(req.params.slug), req.user?.id));
});

const updateSchema = z
  .object({
    name: z.string().min(3).max(40),
    description: z.string().max(1000),
    region: z.enum(REGIONS),
    isRecruiting: z.boolean(),
  })
  .partial();

teamsRouter.patch('/:id', authenticate, async (req, res) => {
  res.json(await teams.updateTeam(currentUser(req).id, String(req.params.id), parse(updateSchema, req.body)));
});

teamsRouter.delete('/:id', authenticate, async (req, res) => {
  await teams.deleteTeam(currentUser(req).id, String(req.params.id));
  res.status(204).end();
});

teamsRouter.get('/:id/matches', async (req, res) => {
  const team = await teams.findTeam(String(req.params.id));
  res.json(await listTeamMatches(team.id));
});

// --- kvietimai ir prašymai
teamsRouter.get('/:id/invitations', authenticate, async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['pending', 'accepted', 'declined', 'cancelled']).default('pending') }), req.query);
  res.json(await teams.listTeamInvitations(currentUser(req).id, String(req.params.id), status));
});

teamsRouter.post('/:id/invitations', authenticate, async (req, res) => {
  const body = parse(z.object({ username: z.string().min(3).max(24), message: z.string().max(300).optional() }), req.body);
  res.status(201).json(await teams.inviteUser(currentUser(req).id, String(req.params.id), body.username, body.message));
});

teamsRouter.post('/:id/join-requests', authenticate, async (req, res) => {
  const body = parse(z.object({ message: z.string().max(300).optional() }), req.body ?? {});
  res.status(201).json(await teams.requestToJoin(currentUser(req).id, String(req.params.id), body.message));
});

// --- nariai
teamsRouter.delete('/:id/members/:userId', authenticate, async (req, res) => {
  const { userId } = parse(z.object({ userId: objectId }), req.params);
  res.json(await teams.removeMember(currentUser(req).id, String(req.params.id), userId));
});

teamsRouter.patch('/:id/members/:userId', authenticate, async (req, res) => {
  const { userId } = parse(z.object({ userId: objectId }), req.params);
  const { role } = parse(z.object({ role: z.enum(['player', 'substitute', 'coach']) }), req.body);
  res.json(await teams.changeMemberRole(currentUser(req).id, String(req.params.id), userId, role));
});

teamsRouter.post('/:id/captain', authenticate, async (req, res) => {
  const { userId } = parse(z.object({ userId: objectId }), req.body);
  res.json(await teams.transferCaptain(currentUser(req).id, String(req.params.id), userId));
});
