import type {EnergyUnit,WeightUnit} from '../types';
import {displayEnergy,displayWeight,energyLabel,energyValue,parseWeight,weightLabel} from './units';
import {number} from './format';

/**
 * The latest weigh-in as a plan's starting weight, in kg, rounded to the one decimal the field
 * shows so the stored value matches what the user sees. Null when there is no usable weigh-in,
 * so an unknown weight is never turned into a default.
 */
export function defaultStartingWeightKg(latestKg: number | null | undefined, unit: WeightUnit): number | null {
  if (latestKg == null || !Number.isFinite(latestKg) || latestKg <= 0) return null;
  const shown = displayWeight(latestKg, unit, 1).replace(/,/g, '');
  const parsedKg = parseWeight(shown, unit);
  return Number.isFinite(parsedKg) && parsedKg > 0 ? parsedKg : null;
}

/** True when all daily calorie targets in the list are identical. */
export function allDaysEqual(values: number[]): boolean {
  if (values.length === 0) return false;
  const first = values[0];
  return values.every(v => v === first);
}

/** Computes weekly pace mass in kg = percent / 100 * weightKg. */
export function weeklyPaceMass(
  percent: number | null | undefined,
  weightKg: number | null | undefined
): number | null {
  if (
    percent == null ||
    weightKg == null ||
    !Number.isFinite(percent) ||
    !Number.isFinite(weightKg) ||
    weightKg <= 0
  ) {
    return null;
  }
  return (Math.abs(percent) / 100) * weightKg;
}

/** A weekly change in the user's units, e.g. '0.5 kg a week'; empty when it is unknown or nothing. */
export function weeklyPaceText(massKg: number | null | undefined, unit: WeightUnit): string {
  if (massKg == null || massKg <= 0) return '';
  return `${displayWeight(massKg, unit, 1)} ${weightLabel(unit)} a week`;
}

/** A percentage without padding zeros, to three decimals at most: 0.25%, 0.351%. */
export const plainPercent = (percent: number): string => `${Number(percent.toFixed(3))}%`;

/** The same with its direction, and a real minus sign: −0.5%, +0.25%. */
export const signedPercent = (percent: number): string =>
  `${percent < 0 ? '−' : percent > 0 ? '+' : ''}${plainPercent(Math.abs(percent))}`;

/**
 * One plain sentence comparing the new daily calories with the accepted plan's, e.g.
 * "25 kcal a day more than now (2,409 kcal)". The difference is taken from the
 * rounded display values so it always agrees with the figures shown beside it.
 */
export function calorieChangeLine(
  previous: number | null | undefined,
  next: number | null | undefined,
  unit: EnergyUnit = 'kcal'
): string {
  if (previous == null || next == null || !Number.isFinite(previous) || !Number.isFinite(next)) {
    return '';
  }
  const label = energyLabel(unit);
  const prevDisplay = displayEnergy(previous, unit);
  const difference = Math.round(energyValue(next, unit) ?? 0) - Math.round(energyValue(previous, unit) ?? 0);
  if (difference === 0) {
    return `Same daily calories as now (${prevDisplay} ${label})`;
  }
  const direction = difference > 0 ? 'more' : 'less';
  return `${number(Math.abs(difference))} ${label} a day ${direction} than now (${prevDisplay} ${label})`;
}
