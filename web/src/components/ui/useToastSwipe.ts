import { useCallback, useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { isExpandedWindow } from '../../lib/breakpoints';
import { calculateSwipeOpacity, calculateSwipeOutcome, classifyGestureAxis, leavesUpwards } from '../../lib/toastSwipe';
import { motionTiming, useReducedMotion } from './Motion';

interface Drag {
  pointerId: number;
  startX: number;
  startY: number;
  startTime: number;
  width: number;
  height: number;
  /** A message at the top of a phone or tablet can also be pushed up and away. */
  lifts: boolean;
  axis: 'pending' | 'sideways' | 'up';
}

const REST = 'translate(0, 0)';
const LEAVE_FALLBACK_MS = 260;

const capture = (node: HTMLElement, pointerId: number, held: boolean) => {
  // Pointer capture may be missing or refuse a pointer in synthetic test environments.
  try {
    if (held) node.setPointerCapture?.(pointerId);
    else if (node.hasPointerCapture?.(pointerId)) node.releasePointerCapture(pointerId);
  } catch {
    // The drag still works while the pointer stays on the card.
  }
};

/**
 * Lets a brief message be swiped away: sideways everywhere, and up where it sits at the top. A short drag glides back.
 * `shown` identifies what the card says, so a message that replaces a leaving one stays.
 */
export function useToastSwipe({ card, shown, onDismiss }: {
  card: RefObject<HTMLDivElement | null>;
  shown: string | number;
  onDismiss: () => void;
}) {
  const reduced = useReducedMotion();
  const drag = useRef<Drag | null>(null);
  /** The glide back to its place after a short drag; a finger that returns takes over from it. */
  const settling = useRef<Animation | null>(null);
  const latest = useRef(shown);
  latest.current = shown;

  const clear = useCallback(() => {
    card.current?.style.removeProperty('transform');
    card.current?.style.removeProperty('opacity');
  }, [card]);

  useEffect(() => {
    clear();
    drag.current = null;
  }, [shown, clear]);

  const leave = (node: HTMLElement, to: string) => {
    if (reduced || typeof node.animate !== 'function') {
      onDismiss();
      return;
    }
    const leaving = latest.current;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (latest.current === leaving) onDismiss();
      // A message that arrived meanwhile took this one's place, and stays.
      else animation.cancel();
    };
    const animation = node.animate([
      { transform: node.style.transform || REST, opacity: node.style.opacity || '1' },
      { transform: to, opacity: '0' },
    ], { ...motionTiming('--motion-exit', 180), fill: 'forwards' });
    animation.onfinish = finish;
    window.setTimeout(finish, LEAVE_FALLBACK_MS);
  };

  const settle = (node: HTMLElement) => {
    const from = { transform: node.style.transform || REST, opacity: node.style.opacity || '1' };
    clear();
    if (reduced || typeof node.animate !== 'function') return;
    // Without a fill: an animation that holds its last frame would outrank the next drag.
    settling.current = node.animate([from, { transform: REST, opacity: '1' }], { ...motionTiming('--motion-exit', 180), fill: 'none' });
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
    const node = card.current;
    if (!node) return;
    settling.current?.cancel();
    settling.current = null;
    capture(node, event.pointerId, true);
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startTime: Date.now(),
      width: node.offsetWidth || 320,
      height: node.offsetHeight || 64,
      lifts: !isExpandedWindow(),
      axis: 'pending',
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    const node = card.current;
    if (!held || !node || held.pointerId !== event.pointerId) return;
    const dx = event.clientX - held.startX;
    const dy = event.clientY - held.startY;
    if (held.axis === 'pending') {
      const axis = classifyGestureAxis(dx, dy);
      if (axis === 'pending') return;
      if (axis === 'vertical' && !held.lifts) {
        capture(node, event.pointerId, false);
        drag.current = null;
        return;
      }
      held.axis = axis === 'vertical' ? 'up' : 'sideways';
    }
    const up = Math.min(0, dy);
    node.style.transform = held.axis === 'up' ? `translate(0, ${up}px)` : `translate(${dx}px, 0)`;
    node.style.opacity = `${held.axis === 'up' ? calculateSwipeOpacity(up, held.height * 2) : calculateSwipeOpacity(dx, held.width)}`;
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    const node = card.current;
    if (!held || held.pointerId !== event.pointerId) return;
    drag.current = null;
    if (!node) return;
    capture(node, event.pointerId, false);
    if (held.axis === 'pending') {
      clear();
      return;
    }
    const elapsed = Date.now() - held.startTime;
    if (held.axis === 'up') {
      if (leavesUpwards(event.clientY - held.startY, elapsed)) leave(node, `translate(0, ${-(held.height + 24)}px)`);
      else settle(node);
      return;
    }
    const outcome = calculateSwipeOutcome(event.clientX - held.startX, elapsed, held.width);
    if (outcome === 'settle') settle(node);
    else leave(node, `translate(${(outcome === 'dismiss-right' ? 1 : -1) * (held.width + 80)}px, 0)`);
  };

  const onPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    clear();
  };

  /** True while a finger rests on the card, so it can wait to leave until it is let go. */
  const isHeld = useCallback(() => drag.current !== null, []);

  return { isHeld, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel } };
}
