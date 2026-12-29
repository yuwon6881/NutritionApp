import type {EnergyUnit} from '../../types';
import {equalDistribution, normaliseDistribution, weekendDistribution} from '../../lib/dailyTargets';
import {DayTargets} from './DayTargets';

interface WeeklyScheduleReviewProps {
  weeklyValues: number[];
  shares?: number[] | null;
  energyUnit: EnergyUnit;
}

export function getWeeklyScheduleSubtitle(values: number[], shares?: number[] | null): string {
  // Shares may be stored on any scale; compare them as percentages of the week, like the schedule step.
  const norm = normaliseDistribution(shares) ?? normaliseDistribution(values);
  if (norm) {
    const weekendShares = weekendDistribution();
    if (norm.every((s, i) => Math.abs(s - weekendShares[i]) < 0.2)) {
      return 'Higher on weekends';
    }
    const equalShares = equalDistribution();
    if (norm.every((s, i) => Math.abs(s - equalShares[i]) < 0.2)) {
      return 'Balanced daily targets';
    }
    return 'Custom schedule';
  }
  return 'Balanced daily targets';
}

export function WeeklyScheduleReview({
  weeklyValues,
  shares,
  energyUnit,
}: WeeklyScheduleReviewProps) {
  const subtitle = getWeeklyScheduleSubtitle(weeklyValues, shares);
  const sum = weeklyValues.reduce((total, v) => total + v, 0);
  const avg = Math.round(sum / (weeklyValues.length || 7));

  return (
    <div className="weekly-review-summary">
      <div className="weekly-summary-head">
        <h4>Daily calories</h4>
        <span className="weekly-summary-sub">{subtitle}</span>
      </div>
      <DayTargets values={weeklyValues} average={avg} energyUnit={energyUnit}/>
    </div>
  );
}
