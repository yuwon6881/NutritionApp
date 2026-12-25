import {TrendingDown,TrendingUp} from 'lucide-react';
import type {EnergyUnit,WeightContextCode,WeightUnit} from '../types';
import type {UnusualWeightDifference} from '../lib/weightContext';
import type {RecentIntake} from '../lib/weighInEvidence';
import type {TrendOutcome} from '../lib/weightSignal';
import {displayEnergy,displayWeight,energyLabel,weightLabel} from '../lib/units';
import {WeightContextPicker} from './WeightContextPicker';

export interface UnusualWeighInNoteProps {
  unusual:UnusualWeightDifference;
  weightUnit:WeightUnit;
  energyUnit:EnergyUnit;
  intake:RecentIntake|null;
  target:number|null|undefined;
  unloggedBefore:boolean;
  /** What saving it does to the trend with the chosen reason. */
  outcome:TrendOutcome;
  value:WeightContextCode|'';
  onChange:(value:WeightContextCode|'')=>void;
}

const outcomeText:Record<TrendOutcome,string>={
  counted:'Counts toward your trend.',
  'until-confirmed':'Left out of your trend until it lasts a few days.',
  'unless-confirmed':'Left out of your trend unless it lasts a few days.',
};

/**
 * The outlier filter already keeps a one-off swing out of the trend, so a reason is optional. The note leads with
 * the difference and one line of evidence, offers the reasons as one-tap chips without a step to open them, and
 * ends with what the trend will do, so a chart that did not follow the reading is no surprise.
 */
export function UnusualWeighInNote({unusual,weightUnit,energyUnit,intake,target,unloggedBefore,outcome,value,onChange}:UnusualWeighInNoteProps){
  const kg=(amount:number)=>`${displayWeight(amount,weightUnit,1)} ${weightLabel(weightUnit)}`;
  const kcal=(amount:number)=>`${displayEnergy(amount,energyUnit)} ${energyLabel(energyUnit)}`;
  const evidence=[
    unloggedBefore?'Day before not logged':null,
    intake?`${intake.days}-day average ${kcal(intake.averageKcal)}${target?` of ${kcal(target)}`:''}`:null,
  ].filter((part):part is string=>part!==null);
  const Direction=unusual.direction==='up'?TrendingUp:TrendingDown;
  return <section className="weight-context-prompt" aria-labelledby="weight-context-heading">
    <div className="weight-context-summary">
      <span className="weight-context-icon" aria-hidden="true"><Direction size={18}/></span>
      <div>
        <h3 id="weight-context-heading">{unusual.direction==='up'?'Up':'Down'} {kg(unusual.differenceKg)} from expected</h3>
        {evidence.length>0&&<p className="weight-context-evidence">{evidence.join(' · ')}</p>}
      </div>
    </div>
    <WeightContextPicker direction={unusual.contextDirection} value={value} onChange={onChange}/>
    <p className="weight-context-outcome" aria-live="polite">{outcomeText[outcome]}</p>
  </section>;
}
