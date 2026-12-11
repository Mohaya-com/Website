/**
 * اسأل معيار: أسئلة محددة تُجاب من البيانات الحية في الخادم مع مصادرها ورابط للشاشة المناسبة.
 * المحادثة تبقى أثناء التنقل بين الشاشات وتُمسح بزر "محادثة جديدة".
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { create } from 'zustand';
import type { AssistantAnswerDTO, AssistantDTO } from '@meyar/core';
import { Bidi } from '../components/Bidi';
import { IconLink, IconPlus, IconSend } from '../components/icons';
import { SampleBadge } from '../components/ui';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';

type Msg = { id: number; role: 'user'; text: string } | ({ id: number; role: 'ai' } & AssistantAnswerDTO);

interface ChatState {
  msgs: Msg[];
  pending: boolean;
  /** يزداد مع كل محادثة جديدة كي تُهمل إجابة وصلت بعد المسح. */
  epoch: number;
}

const useChat = create<ChatState>(() => ({ msgs: [], pending: false, epoch: 0 }));
let nextId = 1;

async function ask(text: string) {
  const q = text.trim();
  const st = useChat.getState();
  if (!q || st.pending) return;
  const epoch = st.epoch;
  useChat.setState({ msgs: [...st.msgs, { id: nextId++, role: 'user', text: q }], pending: true });
  let reply: AssistantAnswerDTO;
  try {
    reply = await api<AssistantAnswerDTO>('/api/assistant', { method: 'POST', json: { question: q } });
  } catch (e) {
    reply = { intent: null, text: `تعذّر الحصول على إجابة: ${(e as Error).message}`, sources: [], action: null };
  }
  if (useChat.getState().epoch !== epoch) return;
  useChat.setState((s) => ({ msgs: [...s.msgs, { id: nextId++, role: 'ai', ...reply }], pending: false }));
}

function Bubble({ m }: { m: Msg }) {
  const me = m.role === 'user';
  return (
    <div
      className={`msg max-w-[86%] border px-3.5 py-3 ${me ? 'self-end rounded-[18px_18px_6px_18px] border-gold bg-gold text-bg' : 'self-start rounded-[18px_18px_18px_6px] border-gold/18 bg-card-2 text-ink'}`}
      data-testid={me ? 'msg-user' : 'msg-ai'}
    >
      <div className="text-[13.5px] leading-[1.8]">
        <Bidi text={m.text} />
      </div>
      {m.role === 'ai' && m.sources.length ? (
        <ul className="m-0 mt-2.5 flex list-none flex-wrap gap-1.5 p-0" aria-label="المصادر">
          {m.sources.map((s) => (
            <li key={s} className="flex items-center gap-1 rounded-full border border-ink/10 bg-ink/6 px-[9px] py-[3px] text-[11px] text-ink-2">
              <IconLink size={10} strokeWidth={2.4} />
              {s}
            </li>
          ))}
        </ul>
      ) : null}
      {m.role === 'ai' && m.action ? (
        <Link to={m.action.href} className="mt-2.5 flex h-10 items-center justify-center gap-1.5 rounded-xl border border-gold text-[13px] font-bold">
          {m.action.label}
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M14 6l-6 6 6 6" />
          </svg>
        </Link>
      ) : null}
    </div>
  );
}

export default function AssistantScreen() {
  const { data } = useApi<AssistantDTO>('/api/assistant', { refreshMs: 5 * 60_000 });
  const msgs = useChat((s) => s.msgs);
  const pending = useChat((s) => s.pending);
  const [draft, setDraft] = useState('');
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs, pending]);

  const asked = new Set(msgs.filter((m) => m.role === 'user').map((m) => m.text));
  const sugg = (data?.suggestions ?? []).filter((s) => !asked.has(s.text));

  const send = (e?: FormEvent) => {
    e?.preventDefault();
    if (!draft.trim() || pending) return;
    void ask(draft);
    setDraft('');
  };
  const reset = () => {
    useChat.setState((s) => ({ msgs: [], pending: false, epoch: s.epoch + 1 }));
    setDraft('');
  };

  return (
    <>
      <header className="chat-x flex items-center gap-3 border-b border-gold/10 pt-[18px] pb-3 lg:pt-7 lg:pb-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[1.5px] border-gold bg-card-2">
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3.5l1.9 4.6 4.6 1.9-4.6 1.9L12 16.5l-1.9-4.6L5.5 10l4.6-1.9z" fill="#E2BE6A" />
            <path d="M18.5 15l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" fill="#E2BE6A" opacity=".6" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="m-0 font-kufi text-[22px] leading-[1.2] font-semibold">اسأل معيار</h1>
            <SampleBadge show={data?.meta.mode === 'fixture'} />
          </div>
          <p className="mt-0.5 mb-0 text-xs text-muted">يجيب بالأرقام ومصادرها · يعرف محفظتك</p>
        </div>
        <button
          type="button"
          onClick={reset}
          aria-label="محادثة جديدة"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border border-gold/20 bg-card text-gold"
        >
          <IconPlus size={19} strokeWidth={1.8} />
        </button>
      </header>

      <div ref={logRef} className="scroll chat-x flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pt-4 pb-3" role="log" aria-live="polite" aria-label="المحادثة">
        <div className="msg max-w-[86%] self-start rounded-[18px_18px_18px_6px] border border-gold/18 bg-card-2 px-3.5 py-3">
          <div className="text-[13.5px] leading-[1.8]">مرحباً، أنا مساعد معيار. اسألني عن الذهب والفضة والأسهم والأحداث القادمة، وسأجيبك بالأرقام ومصادرها.</div>
          <div className="mt-1.5 text-[11px] text-faint">إجاباتي معلومات تحليلية، وليست توصية استثمارية.</div>
        </div>
        {msgs.map((m) => (
          <Bubble key={m.id} m={m} />
        ))}
        {pending ? (
          <div className="flex gap-[5px] self-start rounded-[18px_18px_18px_6px] border border-gold/18 bg-card-2 px-4 py-3.5" role="status" aria-label="يكتب">
            <span className="d1 h-[7px] w-[7px] rounded-full bg-gold" />
            <span className="d2 h-[7px] w-[7px] rounded-full bg-gold" />
            <span className="d3 h-[7px] w-[7px] rounded-full bg-gold" />
          </div>
        ) : null}
      </div>

      {sugg.length ? (
        <div className="scroll chat-x flex shrink-0 gap-2 overflow-x-auto pt-1.5 pb-2 lg:flex-wrap" role="group" aria-label="أسئلة مقترحة">
          {sugg.map((s) => (
            <button
              key={s.id}
              type="button"
              disabled={pending}
              onClick={() => void ask(s.text)}
              className="h-[38px] shrink-0 rounded-full border border-gold/30 bg-card px-3.5 text-[12.5px] font-semibold whitespace-nowrap text-gold disabled:opacity-60"
            >
              {s.text}
            </button>
          ))}
        </div>
      ) : null}

      <form onSubmit={send} className="chat-x flex shrink-0 items-center gap-2 pt-1.5 pb-2.5 lg:pb-6">
        <label htmlFor="ask" className="sr-only">
          اكتب سؤالك
        </label>
        <input
          id="ask"
          type="text"
          value={draft}
          maxLength={300}
          autoComplete="off"
          onChange={(e) => setDraft(e.target.value)}
          placeholder="اكتب سؤالك عن السوق..."
          className="box-border h-12 min-w-0 flex-1 rounded-2xl border border-gold/25 bg-card px-4 text-sm text-ink"
        />
        <button type="submit" aria-label="إرسال" disabled={pending} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border-0 bg-gold text-bg disabled:opacity-60">
          <IconSend size={20} strokeWidth={2} style={{ transform: 'scaleX(-1)' }} />
        </button>
      </form>
    </>
  );
}
