import { useCallback, useEffect, useRef, useState } from 'react';
import { UNDO_WINDOW_MS } from '../../lib/heldMutations';
import { formatToastMessage, MAX_TOAST_MESSAGE_LENGTH } from '../../lib/toastSwipe';
import { ToastCard } from './ToastCard';
import { useToastSwipe } from './useToastSwipe';

/**
 * One undo notice at a time, announced politely and placed under the top bar
 * on phones and tablets, at the foot of a wide window. It closes when its window ends or when swiped/dismissed; a newer
 * notice replaces an older one, whose operation then simply completes.
 */
interface UndoNotice {
  id: number;
  message: string;
  expiresAt: number;
  /** Absent for a plain notice, which offers nothing to undo. */
  onUndo?: () => Promise<boolean> | boolean;
  /** Somewhere to go from a plain notice. */
  action?: { label: string; run: () => void };
  /** Called once if this notice is dismissed or replaced without undoing. */
  onRelease?: () => void;
}

const HELD_RECHECK_MS = 1000;

let current: UndoNotice | null = null;
let nextId = 1;
const listeners = new Set<(notice: UndoNotice | null) => void>();
const dismissListeners = new Set<() => void>();

const publish = (notice: UndoNotice | null) => {
  const previous = current;
  current = notice;
  if (previous?.onRelease) {
    const release = previous.onRelease;
    previous.onRelease = undefined;
    release();
  }
  listeners.forEach(listener => listener(notice));
};

export function showUndo(
  message: string,
  onUndo: () => Promise<boolean> | boolean,
  durationMs = UNDO_WINDOW_MS,
  onRelease?: () => void
) {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    onRelease?.();
    return;
  }
  publish({ id: nextId++, message, expiresAt: Date.now() + durationMs, onUndo, onRelease });
}

/** A brief non-blocking notice in the same slot, for outcomes that need no action. */
export function showNotice(message: string, durationMs = UNDO_WINDOW_MS) {
  publish({ id: nextId++, message, expiresAt: Date.now() + durationMs });
}

/**
 * A notice with one way to follow it up. It waits for an open Undo to finish: replacing that notice
 * would take away the only chance to undo.
 */
export function showAction(message: string, action: { label: string; run: () => void }, durationMs = UNDO_WINDOW_MS) {
  if (current?.onUndo) {
    setTimeout(() => showAction(message, action, durationMs), Math.max(0, current.expiresAt - Date.now()) + 250);
    return;
  }
  publish({ id: nextId++, message, expiresAt: Date.now() + durationMs, action });
}

/** Dismiss the current toast entirely, removing notice, result, and pending timers. */
export function dismissToast(release = true) {
  if (!release && current) current.onRelease = undefined;
  publish(null);
  dismissListeners.forEach(listener => listener());
}

export { MAX_TOAST_MESSAGE_LENGTH, formatToastMessage };

export function UndoToastHost() {
  const [notice, setNotice] = useState<UndoNotice | null>(current);
  const [result, setResult] = useState('');
  const toastRef = useRef<HTMLDivElement>(null);
  const dismiss = useCallback(() => {
    dismissToast();
  }, []);
  const { isHeld, handlers } = useToastSwipe({ card: toastRef, shown: notice?.id ?? result, onDismiss: dismiss });

  /** Runs once the time is up and no finger rests on the notice, so a touch at that moment only delays its end. */
  const whenReleased = useCallback((run: () => void, delay: number) => {
    let timer = 0;
    const check = () => {
      if (!isHeld()) run();
      else timer = window.setTimeout(check, HELD_RECHECK_MS);
    };
    timer = window.setTimeout(check, delay);
    return () => window.clearTimeout(timer);
  }, [isHeld]);

  useEffect(() => {
    listeners.add(setNotice);
    const onDismiss = () => setResult('');
    dismissListeners.add(onDismiss);
    return () => {
      listeners.delete(setNotice);
      dismissListeners.delete(onDismiss);
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    setResult('');
    return whenReleased(() => {
      if (current?.id !== notice.id) return;
      notice.onRelease = undefined;
      publish(null);
    }, Math.max(0, notice.expiresAt - Date.now()));
  }, [notice, whenReleased]);

  useEffect(() => {
    if (!result) return;
    return whenReleased(() => setResult(''), 2500);
  }, [result, whenReleased]);

  useEffect(() => {
    if (!notice && !result) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [notice, result, dismiss]);

  const undo = async () => {
    if (!notice?.onUndo) return;
    notice.onRelease = undefined;
    try {
      const restored = await notice.onUndo();
      if (current?.id !== notice.id) return;
      publish(null);
      setResult(restored ? 'Undone.' : 'Could not undo; the action expired or a later edit depends on it.');
    } catch {
      if (current?.id !== notice.id) return;
      publish(null);
      setResult('Could not undo. Your saved changes are unchanged.');
    }
  };

  if (!notice && !result) return null;

  const action = notice?.action;
  return (
    <ToastCard
      ref={toastRef}
      className="undo-toast"
      message={notice ? notice.message : result}
      onUndo={notice?.onUndo && (() => void undo())}
      action={action && { label: action.label, run: () => { dismiss(); action.run(); } }}
      onDismiss={dismiss}
      {...handlers}
    />
  );
}
