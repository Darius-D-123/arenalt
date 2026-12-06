import { Game } from '../models';
import { slugify } from '../models/common';
import { conflict, notFound } from '../lib/errors';
import { publish } from '../lib/events';

export async function listGames(includeInactive = false) {
  return Game.find(includeInactive ? {} : { isActive: true }).sort({ name: 1 }).lean();
}

export async function getGame(slugOrId: string) {
  const game = await Game.findOne(
    /^[0-9a-f]{24}$/i.test(slugOrId) ? { _id: slugOrId } : { slug: slugOrId.toLowerCase() },
  ).lean();
  if (!game) throw notFound('Žaidimas');
  return game;
}

export async function createGame(input: {
  name: string;
  genre: string;
  teamSize: number;
  maxSubstitutes?: number;
  platforms?: string[];
  description?: string;
  slug?: string;
}) {
  const slug = input.slug ?? slugify(input.name);
  if (await Game.exists({ slug })) throw conflict('Žaidimas su tokiu slug jau yra');
  const game = await Game.create({ ...input, slug });
  publish({ type: 'game.created', entityType: 'game', entityId: game.id, gameId: game.id });
  return game.toJSON();
}

export async function updateGame(id: string, input: Record<string, unknown>) {
  const game = await Game.findByIdAndUpdate(id, { $set: input }, { new: true, runValidators: true }).lean();
  if (!game) throw notFound('Žaidimas');
  publish({ type: 'game.updated', entityType: 'game', entityId: id, gameId: id });
  return game;
}
