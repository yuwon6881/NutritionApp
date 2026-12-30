import type {CSSProperties} from 'react';
import type {CoachResult,UnitPreferences} from '../../types';
import {number} from '../../lib/format';
import {splitFromGrams} from '../../lib/macros';
import {displayEnergy,energyLabel} from '../../lib/units';
import {energyGap,proteinPerKg} from '../../lib/coachTargetSummary';
import {TargetWeeklySummary} from './TargetWeeklySummary';

const MACRO_ROWS=[
  {key:'protein',label:'Protein'},
  {key:'carbs',label:'Carbs'},
  {key:'fat',label:'Fat'}
] as const;

function gapLabel(gap:ReturnType<typeof energyGap>,units:UnitPreferences):string|null{
  if(!gap)return null;
  if(gap.direction==='at')return 'At maintenance';
  return `${displayEnergy(gap.kcal,units.energy)} ${energyLabel(units.energy)} ${gap.direction} maintenance`;
}

/**
 * Daily energy against maintenance, the macro split as one bar over its figures, and the weekly budget. The bar's
 * track is as long as the larger of the two: below maintenance it leaves the gap empty, above it a mark stands
 * where maintenance ends.
 */
export function TargetFigures({result,units,weightKg}:{result:CoachResult;units:UnitPreferences;weightKg?:number|null}){
  const split=splitFromGrams(result.calories,{protein:result.protein,carbs:result.carbs,fat:result.fat});
  const gap=energyGap(result.calories,result.expenditure);
  const label=gapLabel(gap,units);
  const share=result.expenditure&&result.calories?result.calories/result.expenditure:1;
  const perKg=proteinPerKg(result.protein,weightKg);
  return <div className="target-figures">
    <div className="target-energy-figures">
      <div>
        <p>Eat per day</p>
        <strong>{displayEnergy(result.calories,units.energy)} <span className="unit">{energyLabel(units.energy)}</span></strong>
      </div>
      {label&&<div className="target-energy-gap">
        <span className={`target-gap-chip ${gap?.direction}`}>{label}</span>
        <span className="target-gap-detail">Maintenance {displayEnergy(result.expenditure,units.energy)} {energyLabel(units.energy)}</span>
      </div>}
    </div>
    <div className="target-macros-section">
      {split&&<div className="target-macro-track" data-above={gap?.direction==='above'||undefined} style={{'--share':Math.min(share,1),'--mark':Math.min(1/share,1)} as CSSProperties} aria-hidden="true">
        <div className="target-macro-bar">{MACRO_ROWS.map(({key})=><span key={key} className={key} style={{flexGrow:split[key]}}/>)}</div>
      </div>}
      <div className="target-macros-figures target-macro-rows">
        {MACRO_ROWS.map(({key,label:name})=><div key={key} className={key}>
          <p>{name}</p>
          <strong>{number(result[key])} <span className="unit">g</span></strong>
          {split&&<span className="target-macro-meta">{split[key]}%{key==='protein'&&perKg!=null?` · ${perKg} g/kg`:''}</span>}
        </div>)}
      </div>
    </div>
    <TargetWeeklySummary result={result} units={units}/>
  </div>;
}
