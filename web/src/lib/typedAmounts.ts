/** What someone typed into a number field, with the value it was stored as. */
export type TypedAmount = { text: string; value: number | null };

/**
 * A number field shows exactly what was typed while that is still the stored value, so the screen never
 * disagrees with what will be saved. A value that came from elsewhere, such as an estimate or a
 * rescaled portion, shows its rounded form instead.
 */
export function amountText(typed: TypedAmount | undefined, value: number | null | undefined, formatted: number | ''): string | number {
  return typed && Object.is(typed.value, value ?? null) ? typed.text : formatted;
}
