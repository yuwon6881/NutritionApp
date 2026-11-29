import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nativeState = vi.hoisted(() => ({ native: false }));
const plugin = vi.hoisted(() => ({
  beginExportFile: vi.fn(async () => undefined),
  appendExportFile: vi.fn(async (_options: { name: string; base64: string }) => undefined),
  finishExportFile: vi.fn(async () => ({ uri: 'file:///cache/exports/nutrition-export.json' })),
  saveExportFile: vi.fn(async (_options: { name: string; mimeType: string }): Promise<{ outcome: 'saved' | 'cancelled' }> => ({ outcome: 'saved' })),
  discardExportFile: vi.fn(async () => undefined),
}));
const share = vi.hoisted(() => ({ share: vi.fn(async () => ({})) }));

vi.mock('./nativeApp', () => ({ isNativeApp: () => nativeState.native }));
vi.mock('@capacitor/core', () => ({ Capacitor: {}, registerPlugin: () => plugin }));
vi.mock('@capacitor/share', () => ({ Share: share }));

import { downloadApi } from './download';
import { NATIVE_CHUNK_BYTES, toBase64 } from './nativeExportFile';

/** A response whose body arrives in the given pieces, the way a streamed export does. */
function streamed(pieces: Uint8Array[], init: ResponseInit = { status: 200, headers: { 'Content-Type': 'application/json' } }) {
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) { for (const piece of pieces) controller.enqueue(piece); controller.close(); },
  }), init);
}

const text = (value: string) => new TextEncoder().encode(value);

describe('downloadApi', () => {
  beforeEach(() => {
    nativeState.native = false;
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:export'), revokeObjectURL: vi.fn() }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.clearAllMocks(); });

  it('joins a streamed body into one file and saves it in the browser', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => streamed([text('{"a":'), text('1}')])));
    const link = { href: '', download: '', rel: '', click: vi.fn(), remove: vi.fn() };
    vi.stubGlobal('document', { createElement: () => link, body: { appendChild: vi.fn() } });
    const click = link.click;

    await expect(downloadApi('/export', 'nutrition-export.json')).resolves.toBe('saved');

    const blob = (URL.createObjectURL as ReturnType<typeof vi.fn>).mock.calls[0][0] as Blob;
    expect(await blob.text()).toBe('{"a":1}');
    expect(blob.type).toBe('application/json');
    expect(link.download).toBe('nutrition-export.json');
    expect(click).toHaveBeenCalledOnce();
  });

  it('reports a server refusal with the server message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: 'Too many exports.' }), { status: 429 })));
    await expect(downloadApi('/export', 'nutrition-export.json')).rejects.toMatchObject({ message: 'Too many exports.', status: 429 });
  });

  it('keeps reading a slow transfer and gives up only when bytes stop arriving', async () => {
    vi.useFakeTimers();
    let push!: (piece: Uint8Array) => void;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      // Like a real fetch, aborting the request errors its body stream.
      const body = new ReadableStream<Uint8Array>({ start(controller) {
        push = piece => controller.enqueue(piece);
        init.signal!.addEventListener('abort', () => { push = () => undefined; controller.error(new DOMException('aborted', 'AbortError')); });
      } });
      return new Response(body, { status: 200 });
    }));
    const outcome = downloadApi('/export', 'nutrition-export.json');
    const failure = expect(outcome).rejects.toMatchObject({ message: 'The export stopped arriving. Check your connection and try again.' });
    // Three minutes of steady trickle is longer than any overall deadline the old client allowed.
    for (let second = 0; second < 180; second += 30) {
      await vi.advanceTimersByTimeAsync(30_000);
      push(text('x'));
    }
    await vi.advanceTimersByTimeAsync(61_000);
    await failure;
  });

  it('writes the Android export in bounded chunks and saves it through the system picker', async () => {
    nativeState.native = true;
    const big = new Uint8Array(NATIVE_CHUNK_BYTES * 2 + 10).map((_, index) => index % 251);
    vi.stubGlobal('fetch', vi.fn(async () => streamed([big.subarray(0, 1000), big.subarray(1000)])));

    await expect(downloadApi('/export', 'nutrition-export.json')).resolves.toBe('saved');

    expect(plugin.beginExportFile).toHaveBeenCalledWith({ name: 'nutrition-export.json' });
    const sent = plugin.appendExportFile.mock.calls.map(([options]) => options.base64);
    expect(sent).toHaveLength(3);
    expect(sent.join('|')).toBe([
      toBase64(big.subarray(0, NATIVE_CHUNK_BYTES)),
      toBase64(big.subarray(NATIVE_CHUNK_BYTES, NATIVE_CHUNK_BYTES * 2)),
      toBase64(big.subarray(NATIVE_CHUNK_BYTES * 2)),
    ].join('|'));
    expect(plugin.saveExportFile).toHaveBeenCalledWith({ name: 'nutrition-export.json', mimeType: 'application/json' });
    expect(share.share).not.toHaveBeenCalled();
  });

  it('treats a dismissed Android file saver as cancelled, not failed or downloaded', async () => {
    nativeState.native = true;
    vi.stubGlobal('fetch', vi.fn(async () => streamed([text('{}')])));
    plugin.saveExportFile.mockResolvedValueOnce({ outcome: 'cancelled' });
    await expect(downloadApi('/export', 'nutrition-export.json')).resolves.toBe('cancelled');
  });

  it('stops the stall timer once the stream completes so time spent in the Android picker does not fail the export', async () => {
    vi.useFakeTimers();
    nativeState.native = true;
    vi.stubGlobal('fetch', vi.fn(async () => streamed([text('{}')])));
    let finishSave!: (result: { outcome: 'saved' | 'cancelled' }) => void;
    plugin.saveExportFile.mockImplementationOnce(() => new Promise(resolve => { finishSave = resolve; }));

    const pending = downloadApi('/export', 'nutrition-export.json');
    await vi.advanceTimersByTimeAsync(120_000);
    finishSave({ outcome: 'saved' });
    await expect(pending).resolves.toBe('saved');
  });

  it('falls back to the Android share sheet when no document saver is available and discards on cancel', async () => {
    nativeState.native = true;
    vi.stubGlobal('fetch', vi.fn(async () => streamed([text('{}')])));
    plugin.saveExportFile.mockRejectedValueOnce(Object.assign(new Error('No file saver'), { code: 'export_picker_unavailable' }));
    share.share.mockRejectedValueOnce(new Error('Share canceled'));

    await expect(downloadApi('/export', 'nutrition-export.json')).resolves.toBe('cancelled');
    expect(share.share).toHaveBeenCalledWith(expect.objectContaining({ files: ['file:///cache/exports/nutrition-export.json'] }));
    expect(plugin.discardExportFile).toHaveBeenCalledOnce();
  });

  it('clears a half-written Android export when the transfer fails', async () => {
    nativeState.native = true;
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(text('{')); controller.error(new TypeError('network')); } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200 })));
    await expect(downloadApi('/export', 'nutrition-export.json')).rejects.toMatchObject({ message: 'The export download was interrupted. Check your connection and try again.' });
    expect(plugin.discardExportFile).toHaveBeenCalledOnce();
    expect(plugin.saveExportFile).not.toHaveBeenCalled();
    expect(share.share).not.toHaveBeenCalled();
  });
});
