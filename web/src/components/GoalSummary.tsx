import type {CSSProperties} from 'react';
import type {GoalProgress,UnitPreferences,WeightGoalMetric} from '../types';
import {nearDate,number} from '../lib/format';
import {defaultUnits,displayWeight,weightChange,weightLabel} from '../lib/units';
import {goalWeight} from '../lib/goalProgress';
import {maintenanceStanding,standingLabel} from '../lib/maintenanceGoal';
import {FigureRow,type FigureItem} from './ui/Figure';
import {RangeTrack} from './ui/RangeTrack';

/**
 * Where the goal stands under Coach's plan headline: a bar with both ends named, today's weight standing on it, and
 * the percentage between them. A plan by time adds the figures that move, and a maintenance plan shows its range
 * instead, with the trend's place in it. What is left and the finish date are in the headline.
 */
export function GoalSummary({progress,units=defaultUnits,weightGoalMetric='scale',phaseStart,note}:{progress:GoalProgress;units?:UnitPreferences;weightGoalMetric?:WeightGoalMetric;phaseStart?:string|null;note?:string|null}){
  const weight=progress.mode==='weight';
  const unit=weightLabel(units.weight);
  const currentWeight=goalWeight(progress,weightGoalMetric)??progress.startWeight;
  const startWeight=progress.startWeight;
  const targetWeight=progress.targetWeight;
  const maintainsWeight=progress.goal==='maintain'&&targetWeight!=null;
  // Time through the phase says nothing about how well a weight is held; the headline has its end date.
  const timed=!maintainsWeight&&progress.mode==='duration'&&progress.phaseEnd!=null;
  const standing=maintainsWeight?maintenanceStanding(targetWeight,progress.trendWeight):null;
  const isFarther=weight&&startWeight!=null&&targetWeight!=null&&currentWeight!=null&&((targetWeight-startWeight)*(currentWeight-startWeight)<0);
  const movement=isFarther&&startWeight!=null?currentWeight-startWeight:null;
  const movementFormatted=movement!=null?displayWeight(movement,units.weight,1):null;
  const awayText=movement!=null&&movementFormatted!=null&&movementFormatted!=='0'&&movementFormatted!=='0.0'?`${movement>0?'+':''}${movementFormatted} ${unit} since start`:null;
  const hasFigures=weight||maintainsWeight||timed||progress.weeklyChange!=null;
  const kg=(value:number|null|undefined,label:string):FigureItem=>({label,value:displayWeight(value,units.weight,1),unit});
  const sinceStart=timed&&currentWeight!=null&&startWeight!=null?weightChange(startWeight,currentWeight,units.weight):null;
  const figures:FigureItem[]=[
    ...(maintainsWeight?[kg(progress.trendWeight,'Trend weight'),kg(progress.scaleWeight,'Latest weigh-in')]:[]),
    ...(sinceStart!=null||weight&&progress.percent==null?[kg(currentWeight,'Now')]:[]),
    ...(sinceStart!=null?[{label:'Since start',value:sinceStart,unit}]:[]),
    ...(progress.weeklyChange!=null?[kg(progress.weeklyChange,'Per week')]:[]),
  ];
  const ends=weight?[['Start',`${displayWeight(startWeight,units.weight,1)} ${unit}`],['Target',`${displayWeight(targetWeight,units.weight,1)} ${unit}`]]
    :timed?[phaseStart?['Started',nearDate(phaseStart)]:null,['Ends',nearDate(progress.phaseEnd!)]]:null;
  const percent=progress.percent!=null&&<strong className="goal-percent">{number(progress.percent,1)}%{awayText?` · ${awayText}`:''}</strong>;
  return <div className={`goal-summary${progress.complete?' goal-reached':''}`}>
    {standing&&<div className="goal-range">
      <p><span>Maintenance range</span><strong>{standingLabel(standing,units)}</strong></p>
      <RangeTrack position={standing.position} out={standing.offKg>0} low={`${displayWeight(standing.lowKg,units.weight,1)} ${unit}`} high={`${displayWeight(standing.highKg,units.weight,1)} ${unit}`}/>
      <p className="sr-only">{`From ${displayWeight(standing.lowKg,units.weight,1)} to ${displayWeight(standing.highKg,units.weight,1)} ${unit}.`}</p>
      {note&&<p className="goal-range-note">{note}</p>}
    </div>}
    {weight&&currentWeight!=null&&progress.percent!=null&&!maintainsWeight&&<p className="goal-now" style={{'--at':Math.min(Math.max(progress.percent/100,0),1)} as CSSProperties}>
      <span className="sr-only">Now </span><strong>{displayWeight(currentWeight,units.weight,1)} <span className="unit">{unit}</span></strong><i aria-hidden="true"/>
    </p>}
    {progress.percent!=null&&!maintainsWeight&&<progress max="100" value={progress.percent} aria-label={progress.mode==='duration'?'Phase duration progress':'Weight goal progress'}/>}
    {!hasFigures&&<p className="source goal-summary-note">No end date or target weight is set. Accepted targets stay in place until you accept a new plan.</p>}
    {ends&&<dl className={weight?'goal-ends of-weight':'goal-ends'}>
      {ends[0]&&<div><dt>{ends[0][0]}</dt><dd>{ends[0][1]}</dd></div>}
      {percent&&<div><dt className="sr-only">Progress</dt><dd>{percent}</dd></div>}
      <div><dt>{ends[1]![0]}</dt><dd>{ends[1]![1]}</dd></div>
    </dl>}
    {figures.length>0&&<FigureRow className="goal-figures" items={figures}/>}
  </div>;
}
