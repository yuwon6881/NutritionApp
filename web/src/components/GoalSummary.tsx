import {Flag} from 'lucide-react';
import type {GoalProgress,UnitPreferences,WeightGoalMetric} from '../types';
import {number,readableDate} from '../lib/format';
import {defaultUnits,displayWeight,weightLabel} from '../lib/units';
import {maintenanceBandKg} from '../lib/maintenanceGoal';
import {FigureRow,type FigureItem} from './ui/Figure';

const heading=(progress:GoalProgress)=>progress.complete?'Goal complete'
  :(progress.durationReached||progress.scaleReached||progress.trendReached)?'Goal reached'
  :progress.mode==='weight'?'Weight goal'
  :progress.mode==='duration'?'Phase timeline':'Ongoing phase';

/** The goal mark (the flag of the goal-reached banner) leads the Dashboard card's title. */
const GoalIcon=()=><span className="goal-summary-icon" aria-hidden="true"><Flag size={18}/></span>;

/**
 * Where the goal stands: a bar from start to target with both ends named, then the figures that move.
 * `headlined` drops what the card's own headline already says (what is left and the finish date) and
 * moves the percentage between the two ends of the bar.
 */
export function GoalSummary({progress,units=defaultUnits,weightGoalMetric='scale',titleId='dashboard-goal-title',icon=false,headlined=false}:{progress:GoalProgress;units?:UnitPreferences;weightGoalMetric?:WeightGoalMetric;titleId?:string;icon?:boolean;headlined?:boolean}){
  const weight=progress.mode==='weight';
  const unit=weightLabel(units.weight);
  const currentWeight=weightGoalMetric==='trend'
    ?(progress.trendWeight??progress.scaleWeight??progress.startWeight)
    :(progress.scaleWeight??progress.startWeight);
  const startWeight=progress.startWeight;
  const targetWeight=progress.targetWeight;
  const maintainsWeight=progress.goal==='maintain'&&targetWeight!=null;
  const isFarther=weight&&startWeight!=null&&targetWeight!=null&&currentWeight!=null&&((targetWeight-startWeight)*(currentWeight-startWeight)<0);
  const movement=isFarther&&startWeight!=null?currentWeight-startWeight:null;
  const movementFormatted=movement!=null?displayWeight(movement,units.weight,1):null;
  const awayText=movement!=null&&movementFormatted!=null&&movementFormatted!=='0'&&movementFormatted!=='0.0'?`${movement>0?'+':''}${movementFormatted} ${unit} since start`:null;
  const hasFigures=weight||maintainsWeight||Boolean(progress.phaseEnd)||progress.weeklyChange!=null;
  const kg=(value:number|null|undefined,label:string):FigureItem=>({label,value:displayWeight(value,units.weight,1),unit});
  const figures:FigureItem[]=[
    ...(maintainsWeight?[kg(targetWeight,'Maintenance weight'),kg(progress.trendWeight,'Trend weight')]:[]),
    ...(weight?[kg(currentWeight,'Now'),...(headlined?[]:[kg(progress.remaining,'Remaining')])]:[]),
    ...(progress.weeklyChange!=null?[kg(progress.weeklyChange,'Per week')]:[]),
  ];
  const awaitingFinish=weight&&!progress.complete&&!(progress.scaleReached||progress.trendReached);
  const finish=progress.optimisticFinish??progress.estimatedFinish;
  const facts=[
    ...(maintainsWeight?[['Maintenance range',`${displayWeight(targetWeight-maintenanceBandKg,units.weight,1)}–${displayWeight(targetWeight+maintenanceBandKg,units.weight,1)} ${unit}`]]:[]),
    ...(progress.phaseEnd?[['Phase end',readableDate(progress.phaseEnd)]]:[]),
    ...(awaitingFinish&&!headlined?[[progress.optimisticFinish?'Best-case finish':'Estimated finish',finish?readableDate(finish):'Not yet estimable']]:[]),
  ];
  const percent=progress.percent!=null&&<strong className="goal-percent">{number(progress.percent,1)}%{awayText?` · ${awayText}`:''}</strong>;
  return <div className={`goal-summary${progress.complete?' goal-reached':''}`}>
    {!headlined&&<div className="goal-summary-head">
      {icon&&<GoalIcon/>}
      <div className="goal-summary-title-group">
        <h3 id={titleId}>{heading(progress)}</h3>
      </div>
      {percent}
    </div>}
    {progress.percent!=null&&<progress max="100" value={progress.percent} aria-label={progress.mode==='duration'?'Phase duration progress':'Weight goal progress'}/>}
    {!hasFigures&&<p className="source goal-summary-note">No end date or target weight is set. Accepted targets stay in place until you accept a new plan.</p>}
    {weight&&<dl className="goal-ends">
      <div><dt>Start</dt><dd>{displayWeight(startWeight,units.weight,1)} {unit}</dd></div>
      {headlined&&percent&&<div><dt className="sr-only">Progress</dt><dd>{percent}</dd></div>}
      <div><dt>Target</dt><dd>{displayWeight(targetWeight,units.weight,1)} {unit}</dd></div>
    </dl>}
    {figures.length>0&&<FigureRow className="goal-figures" items={figures}/>}
    {facts.length>0&&<dl className="goal-facts">{facts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
  </div>;
}
