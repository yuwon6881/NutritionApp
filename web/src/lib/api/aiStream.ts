import { ApiError, accountHeaders } from '../api';
import {
  AI_CHAT_TIMEOUT_MS,
  buildAiChatBody,
  chatWithAi,
  normalizeAiChatResponse,
  type AiChatResponse,
  type AiChatTurn,
} from './ai';

export interface AiStreamHandlers {
  onStatus?: (label: string) => void;
  onDelta?: (text: string) => void;
  onReset?: () => void;
}

export interface SseEvent {
  event: string;
  data: string;
}

export class SseParser {
  private buffer = '';
  private previousChunkEndedWithCr = false;

  push(chunk: string): SseEvent[] {
    if (chunk.length === 0) return [];
    const start = this.previousChunkEndedWithCr && chunk.startsWith('\n') ? 1 : 0;
    this.previousChunkEndedWithCr = chunk.endsWith('\r');
    this.buffer += chunk.slice(start).replace(/\r\n?/g, '\n');
    const events: SseEvent[] = [];
    let boundary = this.buffer.indexOf('\n\n');
    while (boundary !== -1) {
      const block = this.buffer.slice(0, boundary);
      this.buffer = this.buffer.slice(boundary + 2);
      const event = parseBlock(block);
      if (event) events.push(event);
      boundary = this.buffer.indexOf('\n\n');
    }
    return events;
  }

  flush(): SseEvent[] {
    const rest = this.buffer;
    this.buffer = '';
    this.previousChunkEndedWithCr = false;
    const event = parseBlock(rest);
    return event ? [event] : [];
  }
}

function parseBlock(block: string): SseEvent | null {
  let event = 'message';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (line.length === 0 || line.startsWith(':')) continue;
    const separator = line.indexOf(':');
    const field = separator === -1 ? line : line.slice(0, separator);
    const value = separator === -1 ? '' : line.slice(separator + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  }
  return data.length > 0 ? { event, data: data.join('\n') } : null;
}

const INTERRUPTED = 'The AI connection was interrupted. Please try again.';

export async function streamChatWithAi(
  turn: AiChatTurn,
  handlers: AiStreamHandlers,
  signal?: AbortSignal,
): Promise<AiChatResponse> {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const armIdleTimeout = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { timedOut = true; controller.abort(); }, AI_CHAT_TIMEOUT_MS);
  };
  const forwardAbort = () => controller.abort();
  if (signal?.aborted) forwardAbort();
  else signal?.addEventListener('abort', forwardAbort, { once: true });
  armIdleTimeout();

  try {
    const response = await fetch('/api/ai/chat/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Nutrition-Request': '1', ...accountHeaders('/ai'),
      },
      credentials: 'same-origin',
      body: JSON.stringify(buildAiChatBody(turn)),
      signal: controller.signal,
    });

    if (response.status === 404) {
      clearTimeout(timer);
      return await chatWithAi(turn, signal);
    }

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new ApiError(err.reply ?? err.message ?? 'AI is unavailable. Please try again.', response.status);
    }

    const parser = new SseParser();
    const outcome: { result: AiChatResponse | null } = { result: null };

    const handle = (event: SseEvent) => {
      const data = JSON.parse(event.data) as Record<string, unknown>;
      switch (event.event) {
        case 'status':
          if (typeof data.label === 'string') handlers.onStatus?.(data.label);
          break;
        case 'delta':
          if (typeof data.text === 'string') handlers.onDelta?.(data.text);
          break;
        case 'reset':
          handlers.onReset?.();
          break;
        case 'done':
          outcome.result = normalizeAiChatResponse(data as Partial<AiChatResponse>);
          break;
        case 'error': {
          const body = (data.response ?? {}) as Record<string, unknown>;
          throw new ApiError(
            typeof body.reply === 'string' && body.reply ? body.reply : 'AI is unavailable. Please try again.',
            typeof data.status === 'number' ? data.status : 503,
          );
        }
      }
    };

    const reader = response.body?.getReader();
    if (reader) {
      const decoder = new TextDecoder();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          armIdleTimeout();
          for (const event of parser.push(decoder.decode(value, { stream: true }))) {
            handle(event);
            if (outcome.result) return outcome.result;
          }
        }
        parser.push(decoder.decode()).forEach(handle);
      } finally {
        void reader.cancel().catch(() => {});
      }
    } else {
      parser.push(await response.text()).forEach(handle);
    }
    parser.flush().forEach(handle);

    if (!outcome.result) throw new ApiError(INTERRUPTED, 0);
    return outcome.result;
  } catch (error) {
    if (timedOut && !signal?.aborted) throw new ApiError('The AI took too long to respond. Please try again.', 504);
    if (error instanceof SyntaxError) throw new ApiError(INTERRUPTED, 0);
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }
}
