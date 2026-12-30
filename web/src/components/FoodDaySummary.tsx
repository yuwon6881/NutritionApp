import type {Day,Entry} from '../types';
import {number} from '../lib/format';
import {displayEnergy,energyLabel,type EnergyUnit} from '../lib/units';
import {dayFiber,dayIntake,macroRemainingText} from '../lib/weekNutrition';
import {Button} from './ui/Button';
import {useEasedFigures} from './ui/useEasedFigures';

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

/** A figure on its way to a new value: the eye follows it, and a screen reader is given only where it ends. */
const Counting=({drawn,value}:{drawn:string;value:string})=>drawn===value?<>{value}</>
  :<><span className="sr-only">{value}</span><span aria-hidden="true">{drawn}</span></>;

/**
 * The day's totals at the top of the Food Log, with the day's targets and progress bars at
 * every width. Each macro's bar shows what is left of it, so only going over is put into words. A target that is
 * not known (no accepted plan for the date) shows no bar rather than an empty one. Another day, or a food logged
 * or deleted, counts the figures to their new values as the bars move.
 */
export function FoodDaySummary({
  title,
  statusText,
  statusQuiet = false,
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
  /** The status is what anyone expects of the day, so it is spoken but not shown. */
  statusQuiet?:boolean;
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
  const [protein,carbs,fat]=macros.map(macro=>macro.value);
  const drawn=useEasedFigures<Record<Macro|'total',number|null>>({total:energyKnown?total:null,protein,carbs,fat});
  const energy=(value:number|null)=>value==null?'—':displayEnergy(value,energyUnit);
  return <section className="panel food-day-summary">
    <div className="section-heading">
      <div className="food-day-title-group">
        <h2>{title}</h2>
        <p className="food-day-status-text"><span className={statusQuiet?'sr-only':undefined}>{statusText}</span>{fiber!=null&&<>{statusQuiet?' ':' · '}Fiber <strong>{number(fiber)} g</strong></>}</p>
      </div>
      <div className="food-day-energy">
        <strong className="figure-inline"><Counting drawn={energy(drawn.total)} value={energy(energyKnown?total:null)}/> <span className="unit">{energyLabel(energyUnit)}</span></strong>
        {targetPending?(
          <small className="food-day-target">Target appears after your check-in</small>
        ):calorieTarget!=null&&<small className="food-day-target">of {displayEnergy(calorieTarget,energyUnit)}{energyKnown&&total>0&&<> · <Counting drawn={remainingText(drawn.total??total,calorieTarget,energyUnit)} value={remainingText(total,calorieTarget,energyUnit)}/></>}</small>}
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
          <span className="food-day-value"><Counting drawn={number(drawn[key])} value={number(value)}/>{target==null&&' g'}</span>
          {target!=null&&<small className="food-day-target">/ {number(target)} g</small>}
        </dd>
        {remaining&&<small className={over?'food-day-over':'sr-only'}>{remaining}</small>}
        {target!=null&&<progress className="food-day-progress-bar" aria-label={`${label} logged against target`} value={value??0} max={Math.max(target,1)}/>}
      </div>;
    })}</dl>
  </section>;
}
