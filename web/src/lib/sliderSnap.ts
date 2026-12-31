export interface DragSnap {
  min: number;
  max: number;
  /** Distance between the values a drag can rest on. */
  step: number;
  /** Values a drag catches on from further away than an ordinary step. */
  stops?: readonly number[];
  /** How far from a stop, in slider units, a drag still catches on it. */
  reach?: number;
}

const tidy = (value: number) => Number(value.toFixed(4));
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/**
 * Where a drag comes to rest: on a stop when the finger is near one, otherwise on the nearest
 * whole step. Steps count from zero rather than from the slider's end, so the values stay round.
 */
export function dragValue(raw: number, {min, max, step, stops = [], reach = 0}: DragSnap): number {
  const inside = clamp(raw, min, max);
  const caught = stops
    .filter(stop => Math.abs(stop - inside) <= reach)
    .sort((a, b) => Math.abs(a - inside) - Math.abs(b - inside))[0];
  return caught ?? tidy(clamp(Math.round(inside / step) * step, min, max));
}

/** The next round value in a direction: from 0.477 a step of 0.01 gives 0.48 or 0.47, never 0.487. */
export function nudgeValue(value: number, direction: 1 | -1, step: number, min: number, max: number): number {
  const position = tidy(value / step);
  const next = direction > 0 ? Math.floor(position) + 1 : Math.ceil(position) - 1;
  return tidy(clamp(next * step, min, max));
}
