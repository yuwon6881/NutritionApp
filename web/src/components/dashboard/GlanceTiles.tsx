import {useEffect,type CSSProperties,type ReactNode} from 'react';
import {ChevronRight} from 'lucide-react';
import type {NutritionStore} from '../../useNutritionStore';
import type {AppState,EnergyUnit,GoalProgress,ProgressPeriod} from '../../types';
import {goalGlance,goalLine,trendLine,weekBars,wholePercent} from '../../lib/dashboardGlance';
import {number,shortDate} from '../../lib/format';
import {calculateKnownDayAverage,getTodayStepCount,useGoogleHealth} from '../../lib/googleHealth';
import {shiftIsoDate,weekdayIndex} from '../../lib/loggingCalendar';
import {aimAt} from '../../lib/pageTarget';
import {progressPeriodLabel} from '../../lib/progress';
import {displayEnergy,displayWeight,energyLabel,signedWeight,unitsFor,weightLabel} from '../../lib/units';
import {weekAverage,weekNutrition} from '../../lib/weekNutrition';
import {workoutPlan} from '../../lib/workouts';
import {Button} from '../ui/Button';
import {RangeTrack} from '../ui/RangeTrack';
import {SkeletonBlock} from '../ui/Skeleton';
import {Sparkline} from '../ui/Sparkline';
import {WorkoutSegments} from '../WorkoutSegments';
import {BodyTile} from './BodyTile';
import type {Detail} from './DetailPage';
import type {WeightProgress} from './useWeightProgress';
import './glance.css';

/**
 * One measure at a glance: its name, one figure, one line on how that compares, and a small picture without
 * axes. The whole tile opens the page that holds the rest, and its spoken name carries what the picture shows.
 */
function Tile({kind,name,figure,unit,note,label,attention=false,words=false,onOpen,children}:{kind:string;name:string;figure?:ReactNode;unit?:string;note?:ReactNode;label:string;attention?:boolean;words?:boolean;onOpen:()=>void;children?:ReactNode}){
  return <Button presentation="plain" className={`panel glance-tile glance-${kind}`} aria-label={`${label}. Open details`} onClick={onOpen}>
    <span className="glance-name">{name}{attention&&<span className="glance-dot" aria-hidden="true"/>}<ChevronRight size={16} aria-hidden="true"/></span>
    {figure!=null&&<span className={words?'glance-figure glance-words':'glance-figure'}><strong>{figure}</strong>{unit&&<> <small>{unit}</small></>}</span>}
    {note!=null&&<small className="glance-note">{note}</small>}
    {children&&<span className="glance-plot" aria-hidden="true">{children}</span>}
  </Button>;
}

/** Holds a figure's place while it loads, without making its line any taller. */
const waiting=<SkeletonBlock width={72} height={18}/>;

const share=(name:string,value:number)=>({[name]:value} as CSSProperties);
const LETTERS=['M','T','W','T','F','S','S'];
const letter=(date:string)=>LETTERS[weekdayIndex(date)];

function WeekTile({state,current,energyUnit,checkInDue,onOpen}:{state:AppState;current:string;energyUnit:EnergyUnit;checkInDue:boolean;onOpen:()=>void}){
  const week=weekNutrition(state,current,checkInDue?current:undefined);
  const average=weekAverage(week,current);
  const unit=energyLabel(energyUnit);
  const logged=average.days>0;
  const figure=logged?displayEnergy(average.intake.calories,energyUnit):'—';
  const gap=average.intake.calories==null||average.target.calories==null?null:average.intake.calories-average.target.calories;
  const size=gap==null?'0':displayEnergy(Math.abs(gap),energyUnit);
  const note=!logged?'Nothing logged yet':gap==null?'':size==='0'?'On target':`${size} ${gap<0?'under':'over'} target`;
  return <Tile kind="week" name="This week" figure={figure} unit={logged?`${unit} a day`:undefined} note={note} onOpen={onOpen}
    label={logged?`This week: ${figure} ${unit} a day on average${average.target.calories==null?'':`, target ${displayEnergy(average.target.calories,energyUnit)}`}`:'This week: nothing logged yet'}>
    <span className="glance-bars">{weekBars(week).map(day=><span key={day.date} data-status={day.status} data-today={day.date===current||undefined}>
      <span className="glance-column">
        <i style={share('--share',day.height)}/>
        {day.target!=null&&<b style={share('--target',day.target)}/>}
      </span>
      <small>{letter(day.date)}</small>
    </span>)}</span>
  </Tile>;
}

const PERIOD_WORDS:Record<ProgressPeriod,string>={week:'last week',month:'last month','six-months':'in 6 months',year:'in a year',all:'since the start'};

function WeightTile({store,current,progress,onOpen}:{store:NutritionStore;current:string;progress:WeightProgress;onOpen:()=>void}){
  const units=unitsFor(store.state!.settings);
  const unit=weightLabel(units.weight);
  const {summary}=progress;
  if(!summary&&!progress.error)return <Tile kind="weight" name="Weight" figure={waiting} note="" label="Weight: loading" onOpen={onOpen}/>;
  const stats=summary?.weight.statistics;
  // An edit that has not reached the server leaves the trend unknown, so the scale speaks for the moment.
  const trend=stats&&!stats.trendPending?stats.latestTrendKg:null;
  const value=trend??stats?.latestKg??null;
  const series=summary?.weight.series??[];
  const line=trendLine(series);
  const name=trend==null?'Weight':'Trend weight';
  const moved=trend==null||stats?.trendChangeKg==null?null:`${signedWeight(stats.trendChangeKg,units.weight)} ${unit}`;
  const scale=series.filter(point=>point.scaleKg!=null).at(-1);
  const note=value==null?summary?'No weigh-ins yet':'Not available':moved?`${moved} ${PERIOD_WORDS[summary!.period]}`:'';
  return <Tile kind="weight" name={name} figure={displayWeight(value,units.weight,1)} unit={value==null?undefined:unit} note={note} onOpen={onOpen}
    label={value==null?'Weight: no weigh-ins to show':`${name}: ${displayWeight(value,units.weight,1)} ${unit}${moved?`, ${moved} over ${progressPeriodLabel(summary!.period).toLowerCase()}`:''}`}>
    {line.length>0&&<>
      <Sparkline points={line}/>
      {scale&&<span className="glance-foot"><small>Scale {displayWeight(scale.scaleKg,units.weight,1)} {unit}</small><small>{scale.date===current?'Today':shortDate(scale.date)}</small></span>}
    </>}
  </Tile>;
}

const STEP_DAYS=7;

function StepsTile({store,current,onOpen}:{store:NutritionStore;current:string;onOpen:()=>void}){
  const {state:health,loading}=useGoogleHealth();
  const linked=health.status==='connected'||health.status==='reconnect_required';
  if(!linked){
    // Without steps the page behind the tile is still where activity is connected.
    const label=store.state!.workoutConnected||loading?'Steps':'Activity';
    return <Tile kind="activity" name={label} figure={loading?waiting:'—'} note={loading?'':'Not connected'} label={`${label}${loading?'':': not connected'}`} onOpen={onOpen}/>;
  }
  const count=getTodayStepCount(health.days,current);
  const average=calculateKnownDayAverage(health.days,current);
  const days=Array.from({length:STEP_DAYS},(_,index)=>shiftIsoDate(current,index+1-STEP_DAYS)).map(date=>({date,count:getTodayStepCount(health.days,date)}));
  const top=Math.max(1,...days.map(day=>day.count??0));
  const attention=health.status==='reconnect_required'||Boolean(health.warningMessage)||health.freshness==='stale';
  return <Tile kind="activity" name="Steps today" figure={number(count)} note={average==null?'':`${number(average)} daily average`} attention={attention} onOpen={onOpen}
    label={`Steps today: ${count==null?'none recorded yet':number(count)}${attention?', needs attention':''}`}>
    <span className="glance-bars">{days.map(day=><span key={day.date} data-status={day.count==null?'missing':'known'} data-today={day.date===current||undefined}>
      <span className="glance-column"><i style={share('--share',(day.count??0)/top)}/></span>
      <small>{letter(day.date)}</small>
    </span>)}</span>
  </Tile>;
}

function WorkoutsTile({store,current,onOpen}:{store:NutritionStore;current:string;onOpen:()=>void}){
  const loadWorkouts=store.loadTrainingSummaries;
  useEffect(()=>{void loadWorkouts?.();},[loadWorkouts]);
  const state=store.state!;
  const {items,progress,next}=workoutPlan(state.trainingSummaries??[],current);
  const settled=store.trainingResolved||Boolean(state.trainingSyncedAt)||items.length>0;
  const open=()=>{aimAt('workouts');onOpen();};
  if(!items.length)return <Tile kind="workouts" name="Workouts" words figure={settled?'None planned':waiting} note={settled?'Nothing in the past 7 days':''} label={settled?'Workouts: none planned':'Workouts: loading'} onOpen={open}/>;
  const figure=next?.workoutName??(progress?'All done':items.at(-1)!.workoutName);
  const note=next?next.status==='in_progress'?'In progress':'Up next':progress?'Nothing left this week':`Done ${shortDate(items.at(-1)!.localDate)}`;
  const count=progress?`${progress.done} of ${progress.total} done`:'';
  return <Tile kind="workouts" name="Workouts" words figure={figure} note={note} label={`Workouts: ${figure}, ${note.toLowerCase()}${count?`, ${count}`:''}`} onOpen={open}>
    {progress&&<>
      <WorkoutSegments items={items}/>
      <small>{count}</small>
    </>}
  </Tile>;
}

/** The goal with its bar, both ends, its pace and its finish. The plan behind it is on Coach. */
function GoalTile({progress,store,current,onOpen}:{progress:GoalProgress;store:NutritionStore;current:string;onOpen:()=>void}){
  const units=unitsFor(store.state!.settings);
  const {text}=goalLine(progress,units);
  const {goalRatePercent,phaseStart}=store.state!.profile??{};
  const weight=progress.trendWeight??progress.scaleWeight??progress.startWeight;
  const {figure,unit,percent,ends,range,facts}=goalGlance(progress,units,{current,phaseStart,
    weeklyPaceKg:goalRatePercent&&weight!=null?weight*goalRatePercent/100:null});
  return <Button presentation="plain" className="panel glance-tile glance-goal" aria-label={`${text}${percent==null?'':`, ${wholePercent(percent)} done`}. Open Coach`} onClick={onOpen}>
    <span className="glance-name">Goal<ChevronRight size={16} aria-hidden="true"/></span>
    <span className={unit?'glance-figure':'glance-figure glance-words'}><strong>{figure}</strong>{unit&&<> <small>{unit}</small></>}{percent!=null&&<small className="goal-share">{wholePercent(percent)}</small>}{range&&<small className="goal-share">{range.label}</small>}</span>
    {range&&<RangeTrack {...range}/>}
    {percent!=null&&<span className="goal-track" aria-hidden="true">
      <span className="glance-track"><i style={share('--share',percent/100)}/></span>
      {ends&&<span className="glance-foot"><small>{ends[0]}</small><small>{ends[1]}</small></span>}
    </span>}
    {facts.length>0&&<span className="goal-facts-row" aria-hidden="true">{facts.map(({label,value})=><span key={label}><small>{label}</small><strong>{value}</strong></span>)}</span>}
  </Button>;
}

/** Everything on the Dashboard besides today: one figure each, how it compares, and a way to the rest. */
export function GlanceTiles({store,current,energyUnit,checkInDue,weight,goal,onOpen}:{store:NutritionStore;current:string;energyUnit:EnergyUnit;checkInDue:boolean;weight:WeightProgress;goal:GoalProgress|null;onOpen:(page:Detail|'body'|'coach')=>void}){
  const state=store.state!;
  // Known from the diary itself, so the row is there from the first frame.
  const workouts=Boolean(state.workoutConnected||state.trainingSummaries?.length);
  return <section className="glance" aria-labelledby="dashboard-glance-title">
    <h2 id="dashboard-glance-title" className="sr-only">At a glance</h2>
    {goal&&<GoalTile progress={goal} store={store} current={current} onOpen={()=>onOpen('coach')}/>}
    <WeekTile state={state} current={current} energyUnit={energyUnit} checkInDue={checkInDue} onOpen={()=>onOpen('energy')}/>
    <WeightTile store={store} current={current} progress={weight} onOpen={()=>onOpen('weight')}/>
    <StepsTile store={store} current={current} onOpen={()=>onOpen('activity')}/>
    {workouts&&<WorkoutsTile store={store} current={current} onOpen={()=>onOpen('activity')}/>}
    <BodyTile store={store} onOpen={()=>onOpen('body')}/>
  </section>;
}
