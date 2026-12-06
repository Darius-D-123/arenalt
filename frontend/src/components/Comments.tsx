import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qs, type Paged } from '../api';
import { useAuth } from '../auth';
import { ErrorBox, fmtDate, POLICY_LT, useAction, useFetch } from './ui';

interface CommentItem {
  _id: string;
  text: string;
  author: { _id: string; username: string };
  repliesCount: number;
  isDeleted: boolean;
  createdAt: string;
}

type CommentsPage = Paged<CommentItem> & { canComment: boolean; policy: string };

function CommentRow({ c, canComment, canModerate, onChange, targetType, targetId }: {
  c: CommentItem;
  canComment: boolean;
  canModerate: boolean;
  onChange: () => void;
  targetType: string;
  targetId: string;
}) {
  const { user } = useAuth();
  const [replies, setReplies] = useState<CommentItem[] | null>(null);
  const [reply, setReply] = useState('');
  const act = useAction();

  // Atsakymų išskleidimas – atskiras API kreipinys (fiksuojamas analitikoje)
  const expand = async () => {
    if (replies) return setReplies(null);
    setReplies(await api.get<CommentItem[]>(`/comments/${c._id}/replies`));
  };
  const sendReply = async () => {
    const ok = await act.run(() => api.post('/comments', { targetType, targetId, text: reply, parentId: c._id }));
    if (ok) {
      setReply('');
      setReplies(await api.get<CommentItem[]>(`/comments/${c._id}/replies`));
      onChange();
    }
  };
  const remove = async (id: string) => {
    if (await act.run(() => api.del(`/comments/${id}`))) {
      onChange();
      if (replies) setReplies(await api.get<CommentItem[]>(`/comments/${c._id}/replies`));
    }
  };
  const canDelete = (x: CommentItem) => !x.isDeleted && (x.author._id === user?._id || canModerate);

  return (
    <li className="comment">
      <div className="comment-head">
        <Link to={`/u/${c.author.username}`}>{c.author.username}</Link>
        <span className="muted small">{fmtDate(c.createdAt)}</span>
        {canDelete(c) && (
          <button className="link danger small" onClick={() => remove(c._id)}>
            šalinti
          </button>
        )}
      </div>
      <p className={c.isDeleted ? 'muted' : ''}>{c.text}</p>
      <div className="comment-actions">
        {c.repliesCount > 0 && (
          <button className="link small" onClick={expand}>
            {replies ? 'Slėpti atsakymus' : `Rodyti atsakymus (${c.repliesCount})`}
          </button>
        )}
      </div>
      {replies && (
        <ul className="replies">
          {replies.map((r) => (
            <li key={r._id} className="comment">
              <div className="comment-head">
                <Link to={`/u/${r.author.username}`}>{r.author.username}</Link>
                <span className="muted small">{fmtDate(r.createdAt)}</span>
                {canDelete(r) && (
                  <button className="link danger small" onClick={() => remove(r._id)}>
                    šalinti
                  </button>
                )}
              </div>
              <p className={r.isDeleted ? 'muted' : ''}>{r.text}</p>
            </li>
          ))}
        </ul>
      )}
      {canComment && !c.isDeleted && (
        <div className="reply-box">
          <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Atsakyti…" maxLength={1000} />
          <button disabled={!reply.trim() || act.busy} onClick={sendReply}>
            Atsakyti
          </button>
        </div>
      )}
      <ErrorBox message={act.error} />
    </li>
  );
}

export default function Comments({ targetType, targetId, canModerate = false }: { targetType: 'tournament' | 'match'; targetId: string; canModerate?: boolean }) {
  const [page, setPage] = useState(1);
  const { data, reload } = useFetch<CommentsPage>(`/comments${qs({ targetType, targetId, page, limit: 20 })}`);
  const [text, setText] = useState('');
  const act = useAction();

  const send = async () => {
    if (await act.run(() => api.post('/comments', { targetType, targetId, text }))) {
      setText('');
      setPage(1);
      await reload();
    }
  };

  return (
    <div className="comments">
      <p className="muted small">Komentuoti gali: {POLICY_LT[data?.policy ?? 'everyone']}</p>
      {data?.canComment ? (
        <div className="reply-box">
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Rašykite komentarą…" maxLength={1000} rows={2} />
          <button disabled={!text.trim() || act.busy} onClick={send}>
            Komentuoti
          </button>
        </div>
      ) : (
        <p className="muted">Jūs negalite komentuoti (prisijunkite arba organizatorius apribojo komentavimą).</p>
      )}
      <ErrorBox message={act.error} />
      <ul className="comment-list">
        {data?.items.map((c) => (
          <CommentRow
            key={c._id}
            c={c}
            canComment={Boolean(data.canComment)}
            canModerate={canModerate}
            onChange={reload}
            targetType={targetType}
            targetId={targetId}
          />
        ))}
      </ul>
      {data && data.total === 0 && <p className="muted">Komentarų dar nėra.</p>}
      {data && data.pages > 1 && (
        <div className="pager">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)}>
            ←
          </button>
          <span>
            {page} / {data.pages}
          </span>
          <button disabled={page >= data.pages} onClick={() => setPage(page + 1)}>
            →
          </button>
        </div>
      )}
    </div>
  );
}
