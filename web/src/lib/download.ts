import { ApiError, accountHeaders } from './api';
import { isNativeApp } from './nativeApp';

/** What became of a download: saved by the browser or Android file picker, shared, or cancelled. */
export type DownloadOutcome = 'saved' | 'shared' | 'cancelled';

/** How long the server may take to start answering. Exports stream, so this is not the build time. */
const RESPONSE_TIMEOUT_MS = 90_000;
/** Once bytes flow, a transfer only fails when it stalls; a large export on a slow link keeps going. */
const STALL_TIMEOUT_MS = 60_000;
/** Some browsers start the save after the click returns, so the object URL outlives it briefly. */
const REVOKE_DELAY_MS = 60_000;

const INTERRUPTED = 'The export download was interrupted. Check your connection and try again.';
const STALLED = 'The export stopped arriving. Check your connection and try again.';

/**
 * Downloads an authenticated API export file using the active account header and CSRF guard.
 * The body is read as it arrives with a stall timer rather than one overall deadline, so ten years
 * of diary on a slow connection still completes. In the Android app, where a WebView cannot save a
 * blob link, the file is written to the app cache in chunks and saved via the system file picker
 * (falling back to the share sheet if unavailable).
 */
export async function downloadApi(path: string, filename: string): Promise<DownloadOutcome> {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const controller = new AbortController();
  let stalled = false;
  let timer = setTimeout(() => { stalled = true; controller.abort(); }, RESPONSE_TIMEOUT_MS);
  const progress = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { stalled = true; controller.abort(); }, STALL_TIMEOUT_MS);
  };
  const stopTimer = () => { clearTimeout(timer); };
  try {
    const response = await fetch(`/api${normalized}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'X-Nutrition-Request': '1', ...accountHeaders(normalized) },
      signal: controller.signal,
    });
    progress();
    if (!response.ok) throw await exportError(response);
    const mimeType = cleanMimeType(response.headers.get('Content-Type'), filename);
    if (isNativeApp()) {
      const { saveOrShareExportFile } = await import('./nativeExportFile');
      return await saveOrShareExportFile(readChunks(response, progress, stopTimer), filename, mimeType);
    }
    const parts: Uint8Array<ArrayBuffer>[] = [];
    for await (const part of readChunks(response, progress, stopTimer)) parts.push(part);
    saveBlob(new Blob(parts, { type: mimeType }), filename);
    return 'saved';
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (stalled) throw new ApiError(STALLED, 0);
    if (error instanceof TypeError || (error as Error)?.name === 'AbortError') throw new ApiError(INTERRUPTED, 0);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function cleanMimeType(header: string | null, filename: string): string {
  const mediaType = header?.split(';')[0].trim();
  if (mediaType && mediaType !== 'application/octet-stream') return mediaType;
  if (filename.endsWith('.json')) return 'application/json';
  if (filename.endsWith('.zip')) return 'application/zip';
  return mediaType || 'application/octet-stream';
}

async function exportError(response: Response): Promise<ApiError> {
  let message = 'The export could not be generated.';
  try {
    const data = await response.json() as { message?: string };
    if (data.message) message = data.message;
  } catch { /* Keep safe fallback for proxy or gateway errors. */ }
  return new ApiError(message, response.status);
}

/** The response body as it arrives, calling `onProgress` for every chunk and `onEnd` once finished. */
export async function* readChunks(
  response: Response,
  onProgress: () => void,
  onEnd?: () => void,
): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  try {
    if (!response.body) {
      const whole = new Uint8Array(await response.arrayBuffer());
      onProgress();
      yield whole;
      return;
    }
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        onProgress();
        yield value as Uint8Array<ArrayBuffer>;
      }
    } finally {
      reader.releaseLock();
    }
  } finally {
    onEnd?.();
  }
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
