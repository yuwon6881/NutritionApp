import type {Day,Entry} from '../types';
import {number} from '../lib/format';
import {displayEnergy,energyLabel,type EnergyUnit} from '../lib/units';
import {dayFiber,dayIntake,macroRemainingText} from '../lib/weekNutrition';
import {Button} from './ui/Button';

type Macro='protein'|'carbs'|'fat';
type UnloggedDayDecision='fasting'|'not_logged';

export interface DayTargets {
  calories:number|null;
  protein:number|null;
  carbs:number|null;
  fat:number|null;
}

const MACROS:{key:Macro;label:string}[]=[
  {key:'protein',label:'Protein'},
  {key:'carbs',label:'Carbs'},
  {key:'fat',label:'Fat'},
];

function remainingText(total:number,target:number,unit:EnergyUnit){
  const difference=target-total;
  if(Math.abs(difference)<.5)return 'on target';
  return `${displayEnergy(Math.abs(difference),unit)} ${difference>0?'left':'over'}`;
}

/**
 * The day's totals at the top of the Food Log, with the day's targets and progress bars at
 * every width. A target that is not known (no accepted plan for the date) shows no bar
 * rather than an empty one.
 */
export function FoodDaySummary({
  title,
  statusText,
  entries,
  day,
  count,
  fasting,
  total,
  targets,
  energyUnit,
  isPastDay = false,
  decision,
  savingDecision = false,
  onStatusChange,
  checkInDue = false,
  startsAtZero = false,
  date,
  currentDate,
}:{
  title:string;
  statusText:string;
  entries:Entry[];
  day:Day|undefined;
  count:number;
  fasting:boolean;
  total:number;
  targets:DayTargets;
  energyUnit:EnergyUnit;
  isPastDay?:boolean;
  decision?:UnloggedDayDecision;
  savingDecision?:boolean;
  onStatusChange?:(value:UnloggedDayDecision)=>void;
  checkInDue?:boolean;
  /** Today, with every entry on the device: nothing logged yet is a known zero, as on the Dashboard. */
  startsAtZero?:boolean;
  date?:string;
  currentDate?:string;
}){
  const calorieTarget=targets.calories;
  const isCurrentOrFuture=date&&currentDate?date>=currentDate:!isPastDay;
  const targetPending=checkInDue&&isCurrentOrFuture;
  const {intake}=dayIntake(entries,day);
  const fiber=dayFiber(entries,day);
  const empty=!entries.length;
  const knownZero=empty&&(fasting||startsAtZero);
  const energyKnown=count>0||knownZero;
  const macros=MACROS.map(({key,label})=>({key,label,value:intake[key]??(knownZero?0:null),target:targets[key]}));
  return <section className="panel food-day-summary">
    <div className="section-heading">
      <div className="food-day-title-group">
        <h2>{title}</h2>
        <p className="food-day-status-text">{statusText}{fiber!=null&&<> · Fiber <strong>{number(fiber)} g</strong></>}</p>
      </div>
      <div className="food-day-energy">
        <strong className="figure-inline">{energyKnown?displayEnergy(total,energyUnit):'—'} <span className="unit">{energyLabel(energyUnit)}</span></strong>
        {targetPending?(
          <small className="food-day-target">Target appears after your check-in</small>
        ):calorieTarget!=null&&<small className="food-day-target">of {displayEnergy(calorieTarget,energyUnit)}{energyKnown&&total>0?` · ${remainingText(total,calorieTarget,energyUnit)}`:''}</small>}
      </div>
    </div>
    {isPastDay&&count===0&&onStatusChange&&<div className="food-day-decision">
      <span id="food-day-decision-label">Mark this day as</span>
      <div className="actions" role="group" aria-labelledby="food-day-decision-label">
        <Button size="sm" aria-pressed={decision==='fasting'} disabled={savingDecision} onClick={()=>onStatusChange('fasting')}>Fasting</Button>
        <Button size="sm" aria-pressed={decision==='not_logged'} disabled={savingDecision} onClick={()=>onStatusChange('not_logged')}>Not logged</Button>
      </div>
    </div>}
    {calorieTarget!=null&&!targetPending&&<progress className="food-day-progress-bar" aria-label="Calories logged against target" value={energyKnown?total:0} max={Math.max(calorieTarget,1)}/>}
    <dl className="food-day-nutrients">{macros.map(({key,label,value,target})=>{
      const remaining=empty?null:macroRemainingText(value,target);
      const over=value!=null&&target!=null&&value-target>=0.5;
      return <div key={key} className={`food-day-nutrient ${key}`}>
        <dt>{label}</dt>
        <dd>
          <span className="food-day-value">{number(value)}{target==null&&' g'}</span>
          {target!=null&&<small className="food-day-target">/ {number(target)} g</small>}
        </dd>
        {remaining&&<small className={`food-day-remaining${over?' is-over':''}`}>{remaining}</small>}
        {target!=null&&<progress className="food-day-progress-bar" aria-label={`${label} logged against target`} value={value??0} max={Math.max(target,1)}/>}
      </div>;
    })}</dl>
  </section>;
}
