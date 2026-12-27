import {useMemo,useState,type CSSProperties} from 'react';
import type {AppState,EnergyUnit} from '../../types';
import {longDate,number,shortDate,weekdayShort} from '../../lib/format';
import {displayEnergy,energyLabel} from '../../lib/units';
import {resolveWeekSelection,targetShare,WEEK_AVERAGE,weekAverage,weekNutrition,WEEK_NUTRIENTS,type WeekDay,type WeekNutrient} from '../../lib/weekNutrition';
import {Button} from '../ui/Button';
import {SelectionIndicator} from '../ui/Motion';
import './week-nutrition.css';

const LABELS:Record<WeekNutrient,string>={calories:'Calories',protein:'Protein',carbs:'Carbs',fat:'Fat'};

function amount(key:WeekNutrient,value:number|null,energyUnit:EnergyUnit){
  if(value==null)return '—';
  return key==='calories'?displayEnergy(value,energyUnit):number(value);
}

function unit(key:WeekNutrient,energyUnit:EnergyUnit){
  return key==='calories'?energyLabel(energyUnit):'g';
}

/** What the figures cannot say about the chosen day: why they are missing, or why calories have no target yet. */
function dayNote(day:WeekDay,checkInDue:boolean,current:string){
  if(day.status==='unknown')return 'Not on this device';
  if(day.status==='missing')return 'Nothing logged';
  return checkInDue&&day.date>=current?'Calorie target after check-in':'';
}

function dayStatusText(day:WeekDay){
  if(day.status==='unknown')return 'not stored on this device';
  if(day.status==='missing')return 'nothing logged';
  return '';
}

/** The accessible summary of one day: each figure against its target, in reading order. */
function dayName(day:WeekDay,current:string,energyUnit:EnergyUnit){
  const when=`${longDate(day.date)}${day.date===current?', today':''}`;
  const status=dayStatusText(day);
  if(status)return `${when}: ${status}`;
  const figures=WEEK_NUTRIENTS.map(key=>{
    const label=key==='calories'?'':`${LABELS[key].toLowerCase()} `;
    const target=day.target[key]==null?'no target':`${amount(key,day.target[key],energyUnit)} ${unit(key,energyUnit)}`;
    if(day.status==='future')return `${label}target ${target}`;
    return `${label}${amount(key,day.intake[key],energyUnit)} of ${target}`;
  });
  return `${when}: ${figures.join(', ')}`;
}

/**
 * Nutrition against targets for each day of this Monday-based week, after the
 * MacroFactor dashboard: four bars per day, today boxed. The figures carry their own name: they
 * open on the average of the week's past logged days, because the card above already gives today's
 * figures; selecting a day shows that day, and selecting it again returns to the average.
 * Unknown and unlogged days keep empty tracks and say so; nothing reads as zero.
 */
export function WeekNutritionCard({state,current,energyUnit,checkInDue=false}:{state:AppState;current:string;energyUnit:EnergyUnit;checkInDue?:boolean}){
  const week=useMemo(()=>weekNutrition(state,current,checkInDue?current:undefined),[state,current,checkInDue]);
  const average=useMemo(()=>weekAverage(week,current),[week,current]);
  // null follows the default: the week so far, or today while no earlier day has been logged.
  const [choice,setChoice]=useState<string|null>(null);
  const selected=resolveWeekSelection(choice??(average.days?WEEK_AVERAGE:null),week,current);
  const day=week.find(item=>item.date===selected);
  const readout=day??{intake:average.intake,target:average.target,status:average.days?'known':'missing'};
  const caption=!day?'Daily average':day.date===current?'Today':`${weekdayShort(day.date)}, ${shortDate(day.date)}`;
  const note=day&&dayNote(day,checkInDue,current);
  return <article className="panel week-nutrition" aria-labelledby="week-nutrition-title">
    <h3 id="week-nutrition-title" className="dashboard-card-title week-nutrition-title">This week</h3>
    <SelectionIndicator active={selected} className="week-nutrition-days" role="group" ariaLabel="Days this week">
      {week.map(item=>{
        const pressed=item.date===selected;
        return <Button
          key={item.date}
          presentation="plain"
          data-selection-key={item.date}
          data-status={item.status}
          data-today={item.date===current||undefined}
          className="week-day"
          aria-pressed={pressed}
          aria-label={dayName(item,current,energyUnit)}
          onClick={()=>setChoice(!pressed?item.date:average.days?WEEK_AVERAGE:null)}
        >
          <span className="week-day-bars" aria-hidden="true">
            {WEEK_NUTRIENTS.map(key=>{
              const share=targetShare(item.intake[key],item.target[key]);
              // Logged with nothing to compare against: a quiet full track, never a guessed share.
              const untargeted=item.status==='known'&&item.intake[key]!=null&&item.target[key]==null;
              return <span key={key} className={`week-day-bar ${key}`} data-untargeted={untargeted||undefined}>
                {share!=null&&share>0&&<span style={{'--share':share} as CSSProperties}/>}
              </span>;
            })}
          </span>
          <span className="week-day-name" aria-hidden="true">{weekdayShort(item.date).slice(0,1)}</span>
          <span className="week-day-date" aria-hidden="true">{Number(item.date.slice(8))}</span>
        </Button>;
      })}
    </SelectionIndicator>
    <div className="week-nutrition-readout">
      <p className="week-nutrition-caption" aria-live="polite">{caption}{note&&<> <small>{note}</small></>}</p>
      <dl className="week-nutrition-figures">
        {WEEK_NUTRIENTS.map(key=><div key={key} className={`week-nutrition-figure ${key}`} data-untargeted={readout.target[key]==null||undefined}>
          <dt>{LABELS[key]}</dt>
          <dd>
            <strong>{readout.status==='future'?'—':amount(key,readout.intake[key],energyUnit)}</strong>
            <small>{readout.target[key]==null?` ${unit(key,energyUnit)}`:` / ${amount(key,readout.target[key],energyUnit)} ${unit(key,energyUnit)}`}</small>
          </dd>
        </div>)}
      </dl>
    </div>
  </article>;
}
