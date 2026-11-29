import { registerPlugin } from '@capacitor/core';
import type { DownloadOutcome } from './download';

interface ExportFilePlugin {
  beginExportFile(options: { name: string }): Promise<void>;
  appendExportFile(options: { name: string; base64: string }): Promise<void>;
  finishExportFile(options: { name: string }): Promise<{ uri: string }>;
  saveExportFile(options: { name: string; mimeType: string }): Promise<{ outcome: 'saved' | 'cancelled' }>;
  discardExportFile(): Promise<void>;
}

const nativeDevice = registerPlugin<ExportFilePlugin>('NutritionDevice');

/** Bytes per bridge message: large enough to keep calls few, small enough to keep each message modest. */
export const NATIVE_CHUNK_BYTES = 512 * 1024;

/**
 * Writes an export into the app cache in bounded chunks, then opens the Android file saver so the
 * person can save it directly to Downloads/Files or Drive (falling back to the share sheet only if
 * no document saver is available). Dismissing either UI discards the temp file and is not an error.
 */
export async function saveOrShareExportFile(
  chunks: AsyncIterable<Uint8Array>,
  filename: string,
  mimeType = 'application/octet-stream',
): Promise<DownloadOutcome> {
  let staged = false;
  try {
    await nativeDevice.beginExportFile({ name: filename });
    staged = true;
    let pending: Uint8Array[] = [];
    let pendingBytes = 0;
    const flush = async () => {
      if (!pendingBytes) return;
      await nativeDevice.appendExportFile({ name: filename, base64: toBase64(join(pending, pendingBytes)) });
      pending = [];
      pendingBytes = 0;
    };
    for await (const chunk of chunks) {
      for (let offset = 0; offset < chunk.length;) {
        const piece = chunk.subarray(offset, offset + NATIVE_CHUNK_BYTES - pendingBytes);
        pending.push(piece);
        pendingBytes += piece.length;
        offset += piece.length;
        if (pendingBytes >= NATIVE_CHUNK_BYTES) await flush();
      }
    }
    await flush();
    try {
      const { outcome } = await nativeDevice.saveExportFile({ name: filename, mimeType });
      return outcome === 'saved' ? 'saved' : 'cancelled';
    } catch (error) {
      if (!shouldFallbackToShare(error)) throw error;
    }
    const { uri } = await nativeDevice.finishExportFile({ name: filename });
    const { Share } = await import('@capacitor/share');
    try {
      await Share.share({ title: filename, dialogTitle: 'Save or send your export', files: [uri] });
      return 'shared';
    } catch (error) {
      if (/cancel/i.test((error as Error)?.message ?? '')) {
        await nativeDevice.discardExportFile().catch(() => undefined);
        return 'cancelled';
      }
      throw error;
    }
  } catch (error) {
    if (staged) await nativeDevice.discardExportFile().catch(() => undefined);
    throw error;
  }
}

function shouldFallbackToShare(error: unknown): boolean {
  const code = (error as { code?: string })?.code ?? '';
  const message = (error as Error)?.message ?? '';
  return code === 'export_picker_unavailable' || code === 'UNIMPLEMENTED' || /not implemented/i.test(message);
}

function join(parts: Uint8Array[], length: number): Uint8Array {
  if (parts.length === 1) return parts[0];
  const joined = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { joined.set(part, offset); offset += part.length; }
  return joined;
}

/** Base64 without building one argument list per byte, which overflows the stack on large chunks. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}
