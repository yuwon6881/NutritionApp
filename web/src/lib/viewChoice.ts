import type {CoachingSettings,Mutation} from '../types';

const viewKeys:ReadonlySet<string>=new Set<keyof CoachingSettings>([
  'progressTab','weightChartView','activityView','energyChartView','todayNutritionView','weightPeriod','energyPeriod'
]);

/**
 * True for a settings change that only picks which view of a card is open. The server keeps the latest
 * choice without a revision check (`CoachingSettingsInput.ChangesOnlyViews`), so it never needs review
 * and says nothing about whether this device has seen the current coaching settings.
 */
export function isViewChoice(op:Pick<Mutation,'kind'|'data'>):boolean{
  if(op.kind!=='settings'||!op.data||typeof op.data!=='object')return false;
  const changed=Object.entries(op.data).filter(([,value])=>value!=null).map(([key])=>key);
  return changed.length>0&&changed.every(key=>viewKeys.has(key));
}
