import { Types } from 'mongoose';
import { Comment, Match, ModerationLog, Tournament } from '../models';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { publish } from '../lib/events';
import { canComment, canView, isAdmin, isStaff, type Viewer } from './access';

type TargetType = 'tournament' | 'match';

/** Randa turnyrą, kuriam priklauso komentuojamas objektas */
async function resolveTarget(targetType: TargetType, targetId: string) {
  if (targetType === 'tournament') {
    const t = await Tournament.findById(targetId);
    if (!t) throw notFound('Turnyras');
    return { t, match: null };
  }
  const match = await Match.findById(targetId).select('tournament label').lean();
  if (!match) throw notFound('Mačas');
  const t = await Tournament.findById(match.tournament);
  if (!t) throw notFound('Turnyras');
  return { t, match };
}

const mask = <T extends { isDeleted?: boolean; text?: string }>(c: T) =>
  c.isDeleted ? { ...c, text: '[komentaras pašalintas]' } : c;

export async function listComments(targetType: TargetType, targetId: string, viewer: Viewer, page: number, limit: number) {
  const { t } = await resolveTarget(targetType, targetId);
  if (!(await canView(t, viewer))) throw notFound('Turnyras');
  const filter = { targetType, targetId: new Types.ObjectId(targetId), parent: null };
  const [items, total] = await Promise.all([
    Comment.find(filter)
      .populate('author', 'username firstName lastName')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Comment.countDocuments(filter),
  ]);
  return { items: items.map(mask), total, canComment: await canComment(t, viewer), policy: t.commentPolicy };
}

/** Atsakymų išskleidimas – atskiras veiksmas, todėl kaupiamas analitikoje */
export async function listReplies(commentId: string, viewer: Viewer) {
  const parent = await Comment.findById(commentId).lean();
  if (!parent) throw notFound('Komentaras');
  const t = await Tournament.findById(parent.tournament);
  if (!t || !(await canView(t, viewer))) throw notFound('Komentaras');
  const replies = await Comment.find({ parent: parent._id })
    .populate('author', 'username firstName lastName')
    .sort({ createdAt: 1 })
    .lean();
  publish({
    type: 'comments.expanded',
    actorId: viewer.id,
    entityType: 'comment',
    entityId: commentId,
    tournamentId: String(t._id),
    gameId: String(t.game),
  });
  return replies.map(mask);
}

export async function createComment(
  viewer: Viewer,
  input: { targetType: TargetType; targetId: string; text: string; parentId?: string },
) {
  const { t, match } = await resolveTarget(input.targetType, input.targetId);
  if (!(await canView(t, viewer))) throw notFound('Turnyras');
  if (!(await canComment(t, viewer))) {
    throw forbidden(
      t.commentPolicy === 'nobody'
        ? 'Komentavimas šiame turnyre išjungtas'
        : 'Komentuoti gali tik turnyro dalyviai ir organizatoriai',
    );
  }
  let parent = null;
  if (input.parentId) {
    parent = await Comment.findById(input.parentId);
    if (!parent || String(parent.targetId) !== input.targetId) throw badRequest('Neteisingas tėvinis komentaras');
    if (parent.parent) throw badRequest('Atsakyti galima tik į pagrindinį komentarą');
  }

  const comment = await Comment.create({
    targetType: input.targetType,
    targetId: input.targetId,
    tournament: t._id,
    author: viewer.id,
    parent: parent?._id ?? null,
    text: input.text,
  });
  if (parent) await Comment.updateOne({ _id: parent._id }, { $inc: { repliesCount: 1 } });
  if (match) await Match.updateOne({ _id: match._id }, { $inc: { 'counters.comments': 1 } });
  else await Tournament.updateOne({ _id: t._id }, { $inc: { 'counters.comments': 1 } });

  publish({
    type: 'comment.created',
    actorId: viewer.id,
    entityType: 'comment',
    entityId: comment.id,
    tournamentId: String(t._id),
    gameId: String(t.game),
    data: { targetType: input.targetType, isReply: Boolean(parent) },
  });
  return Comment.findById(comment._id).populate('author', 'username firstName lastName').lean();
}

/** Pašalinti gali autorius, turnyro organizatorius / moderatoriai ir administratorius */
export async function deleteComment(viewer: Viewer, commentId: string) {
  const c = await Comment.findById(commentId);
  if (!c || c.isDeleted) throw notFound('Komentaras');
  const t = await Tournament.findById(c.tournament);
  if (!t) throw notFound('Turnyras');
  const isAuthor = String(c.author) === viewer.id;
  const staff = isStaff(t, viewer) || isAdmin(viewer);
  if (!isAuthor && !staff) throw forbidden();

  c.isDeleted = true;
  c.deletedBy = new Types.ObjectId(viewer.id);
  await c.save();
  if (c.targetType === 'match') await Match.updateOne({ _id: c.targetId }, { $inc: { 'counters.comments': -1 } });
  else await Tournament.updateOne({ _id: t._id }, { $inc: { 'counters.comments': -1 } });

  if (!isAuthor) {
    await ModerationLog.create({
      tournament: t._id,
      actor: viewer.id,
      action: 'delete_comment',
      targetType: 'comment',
      targetId: c._id,
      details: c.text.slice(0, 100),
    });
  }
  publish({ type: 'comment.deleted', actorId: viewer.id, entityType: 'comment', entityId: c.id, tournamentId: String(t._id), gameId: String(t.game) });
}
