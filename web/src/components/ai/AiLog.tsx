import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { AiActionBatch, AiChatMessage } from '../../lib/api/ai';
import { spokenAiMessage } from '../../lib/aiMessage';
import { Spoken } from '../ui/Spoken';
import { suggestedScreens } from './AiActionReview';
import type { PendingTurnState } from './AiPendingReply';

interface Props {
  children: ReactNode;
  /** The conversation pieces that should pull the view to the newest content when they change. */
  messages: readonly AiChatMessage[];
  pendingReply: PendingTurnState | null;
  actionBatches: readonly AiActionBatch[];
  /** The saved conversation is on its way: what arrives is history, not news. */
  loading: boolean;
}

/**
 * What a screen reader is told as it happens: that an answer is being written, then the whole answer, once. The
 * conversation itself stays silent, because its words arrive in pieces and would be read over and over.
 */
function useSpokenReply({ messages, pendingReply, actionBatches, loading }: Omit<Props, 'children'>): string {
  const [spoken, setSpoken] = useState('');
  const waited = useRef(false);
  const status = pendingReply && !pendingReply.text ? `${pendingReply.status ?? 'Thinking'}…` : null;
  const waiting = pendingReply !== null;
  useEffect(() => { if (status) setSpoken(status); }, [status]);
  useEffect(() => {
    if (waiting) { waited.current = true; return; }
    if (loading || !waited.current) return;
    waited.current = false;
    const latest = messages.at(-1);
    const suggested = actionBatches.at(-1);
    setSpoken(latest?.role !== 'assistant' ? ''
      : [spokenAiMessage(latest.content), suggested && `Suggested screen: ${suggestedScreens(suggested)}`].filter(Boolean).join('\n'));
  }, [waiting, loading, messages, actionBatches]);
  return spoken;
}

/**
 * The scrolling conversation. It owns the follow-the-newest behaviour so it also runs when the
 * dialog mounts after the conversation has already loaded, which an effect in the parent would miss.
 */
export function AiLog({ children, messages, pendingReply, actionBatches, loading }: Props) {
  const log = useRef<HTMLDivElement>(null);
  const spoken = useSpokenReply({ messages, pendingReply, actionBatches, loading });
  useLayoutEffect(() => {
    const element = log.current;
    if (!element) return;
    const follow = () => { element.scrollTop = element.scrollHeight; };
    follow();
    // Web fonts and the dialog's entrance can still change the height a frame later.
    const frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [messages, pendingReply, actionBatches]);
  return <>
    <div className="ai-chat-log" ref={log} role="log" aria-label="Conversation" aria-live="off">{children}</div>
    <Spoken text={spoken} />
  </>;
}
