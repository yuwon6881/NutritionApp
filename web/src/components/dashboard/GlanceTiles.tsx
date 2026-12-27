import {useEffect,type CSSProperties,type ReactNode} from 'react';
import {ChevronRight,Flag,Ruler} from 'lucide-react';
import type {NutritionStore} from '../../useNutritionStore';
import type {AppState,EnergyUnit,GoalProgress} from '../../types';
import {goalLine,trendLine,weekBars,wholePercent} from '../../lib/dashboardGlance';
import {number} from '../../lib/format';
import {getTodayStepCount,useGoogleHealth} from '../../lib/googleHealth';
import {shiftIsoDate} from '../../lib/loggingCalendar';
import {progressPeriodLabel} from '../../lib/progress';
import {displayEnergy,displayWeight,energyLabel,signedWeight,unitsFor,weightLabel} from '../../lib/units';
import {weekAverage,weekNutrition} from '../../lib/weekNutrition';
import {Button} from '../ui/Button';
import {SkeletonBlock} from '../ui/Skeleton';
import type {Detail} from './DetailPage';
import type {WeightProgress} from './useWeightProgress';
import './glance.css';

/**
 * One measure at a glance: its name, one figure and a small picture without axes or words. The whole
 * tile opens the page that holds the rest, and its spoken name carries what the picture shows.
 */
function Tile({kind,name,figure,unit,label,attention=false,words=false,onOpen,children}:{kind:string;name:string;figure:ReactNode;unit?:string;label:string;attention?:boolean;words?:boolean;onOpen:()=>void;children?:ReactNode}){
  return <Button presentation="plain" className={`panel glance-tile glance-${kind}`} aria-label={`${label}. Open details`} onClick={onOpen}>
    <span className="glance-name">{name}{attention&&<span className="glance-dot" aria-hidden="true"/>}<ChevronRight size={16} aria-hidden="true"/></span>
    <span className={words?'glance-figure glance-words':'glance-figure'}><strong>{figure}</strong>{unit&&<> <small>{unit}</small></>}</span>
    {children&&<span className="glance-plot" aria-hidden="true">{children}</span>}
  </Button>;
}

/** Holds a figure's place while it loads, without making its line any taller. */
const waiting=<SkeletonBlock width={72} height={18}/>;

const share=(name:string,value:number)=>({[name]:value} as CSSProperties);

function WeekTile({state,current,energyUnit,checkInDue,onOpen}:{state:AppState;current:string;energyUnit:EnergyUnit;checkInDue:boolean;onOpen:()=>void}){
  const week=weekNutrition(state,current,checkInDue?current:undefined);
  const average=weekAverage(week,current);
  const unit=energyLabel(energyUnit);
  const logged=average.days>0;
  const figure=logged?displayEnergy(average.intake.calories,energyUnit):'—';
  return <Tile kind="week" name="This week" figure={figure} unit={logged?`${unit} a day`:'Nothing logged yet'} onOpen={onOpen}
    label={logged?`This week: ${figure} ${unit} a day on average${average.target.calories==null?'':`, target ${displayEnergy(average.target.calories,energyUnit)}`}`:'This week: nothing logged yet'}>
    <span className="glance-bars">{weekBars(week).map(day=><span key={day.date} data-status={day.status} data-today={day.date===current||undefined}>
      <i style={share('--share',day.height)}/>
      {day.target!=null&&<b style={share('--target',day.target)}/>}
    </span>)}</span>
  </Tile>;
}

function WeightTile({store,progress,onOpen}:{store:NutritionStore;progress:WeightProgress;onOpen:()=>void}){
  const units=unitsFor(store.state!.settings);
  const unit=weightLabel(units.weight);
  const {summary}=progress;
  if(!summary&&!progress.error)return <Tile kind="weight" name="Weight" figure={waiting} label="Weight: loading" onOpen={onOpen}/>;
  const stats=summary?.weight.statistics;
  // An edit that has not reached the server leaves the trend unknown, so the scale speaks for the moment.
  const trend=stats&&!stats.trendPending?stats.latestTrendKg:null;
  const value=trend??stats?.latestKg??null;
  const line=trendLine(summary?.weight.series??[]);
  const name=trend==null?'Weight':'Trend weight';
  const change=trend==null||stats?.trendChangeKg==null?'':`, ${signedWeight(stats.trendChangeKg,units.weight)} ${unit} over ${progressPeriodLabel(summary!.period).toLowerCase()}`;
  return <Tile kind="weight" name={name} figure={displayWeight(value,units.weight,1)} unit={value==null?summary?'No weigh-ins yet':'Not available':unit} onOpen={onOpen}
    label={value==null?'Weight: no weigh-ins to show':`${name}: ${displayWeight(value,units.weight,1)} ${unit}${change}`}>
    {line.length>0&&<>
      <svg className="glance-line" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points={line.map(point=>`${point.x},${point.y}`).join(' ')} vectorEffect="non-scaling-stroke"/></svg>
      <span className="glance-line-end" style={share('--y',line.at(-1)!.y)}/>
    </>}
  </Tile>;
}

const STEP_DAYS=7;

function ActivityTile({store,current,onOpen}:{store:NutritionStore;current:string;onOpen:()=>void}){
  const {state:health,loading}=useGoogleHealth();
  const state=store.state!;
  const loadWorkouts=store.loadTrainingSummaries;
  // Steps lead when they are connected; without them the next workout does, so its plan has to be read.
  const linked=health.status==='connected'||health.status==='reconnect_required';
  const needsWorkouts=!linked&&!loading&&Boolean(state.workoutConnected);
  useEffect(()=>{if(needsWorkouts)void loadWorkouts?.();},[needsWorkouts,loadWorkouts]);
  if(!linked){
    const next=state.trainingSummaries?.find(item=>item.status==='in_progress')??state.trainingSummaries?.find(item=>item.status==='upcoming');
    if(next)return <Tile kind="activity" name="Next workout" words figure={next.workoutName} label={`Next workout: ${next.workoutName}`} onOpen={onOpen}/>;
    return <Tile kind="activity" name="Activity" figure={loading?waiting:'—'} unit={loading||state.workoutConnected?undefined:'Not connected'} label={`Activity${loading||state.workoutConnected?'':': not connected'}`} onOpen={onOpen}/>;
  }
  const count=getTodayStepCount(health.days,current);
  const days=Array.from({length:STEP_DAYS},(_,index)=>shiftIsoDate(current,index+1-STEP_DAYS)).map(date=>({date,count:getTodayStepCount(health.days,date)}));
  const top=Math.max(1,...days.map(day=>day.count??0));
  const attention=health.status==='reconnect_required'||Boolean(health.warningMessage)||health.freshness==='stale';
  return <Tile kind="activity" name="Steps today" figure={number(count)} attention={attention} onOpen={onOpen}
    label={`Steps today: ${count==null?'none recorded yet':number(count)}${attention?', needs attention':''}`}>
    <span className="glance-bars">{days.map(day=><span key={day.date} data-status={day.count==null?'missing':'known'} data-today={day.date===current||undefined}><i style={share('--share',(day.count??0)/top)}/></span>)}</span>
  </Tile>;
}

/** The goal in one line with its bar. The plan behind it is on Coach. */
function GoalRow({progress,store,onOpen}:{progress:GoalProgress;store:NutritionStore;onOpen:()=>void}){
  const {text,percent}=goalLine(progress,unitsFor(store.state!.settings));
  return <Button presentation="plain" className="panel glance-row glance-goal" aria-label={`${text}${percent==null?'':`, ${wholePercent(percent)} done`}. Open Coach`} onClick={onOpen}>
    <Flag size={18} aria-hidden="true"/>
    <span className="glance-row-name">{text}</span>
    {percent!=null&&<>
      <span className="glance-track" aria-hidden="true"><i style={share('--share',percent/100)}/></span>
      <small aria-hidden="true">{wholePercent(percent)}</small>
    </>}
    <ChevronRight size={16} aria-hidden="true"/>
  </Button>;
}

function BodyRow({store,onOpen}:{store:NutritionStore;onOpen:()=>void}){
  const waiting=(store.local?.photoDrafts?.length??0)+(store.local?.bodyDrafts?.length??0);
  return <Button presentation="plain" className="panel glance-row glance-body" aria-label={`Body measurements and photos${waiting?`, ${waiting} waiting to sync`:''}. Open details`} onClick={onOpen}>
    <Ruler size={18} aria-hidden="true"/>
    <span className="glance-row-name">Body</span>
    {waiting>0&&<small aria-hidden="true">{waiting} waiting to sync</small>}
    <ChevronRight size={16} aria-hidden="true"/>
  </Button>;
}

/** Everything on the Dashboard besides today: one figure each, and a way to the rest. */
export function GlanceTiles({store,current,energyUnit,checkInDue,weight,goal,onOpen}:{store:NutritionStore;current:string;energyUnit:EnergyUnit;checkInDue:boolean;weight:WeightProgress;goal:GoalProgress|null;onOpen:(page:Detail|'body'|'coach')=>void}){
  const state=store.state!;
  return <section className="glance" aria-labelledby="dashboard-glance-title">
    <h2 id="dashboard-glance-title" className="sr-only">At a glance</h2>
    <WeekTile state={state} current={current} energyUnit={energyUnit} checkInDue={checkInDue} onOpen={()=>onOpen('energy')}/>
    <WeightTile store={store} progress={weight} onOpen={()=>onOpen('weight')}/>
    <ActivityTile store={store} current={current} onOpen={()=>onOpen('activity')}/>
    {goal&&<GoalRow progress={goal} store={store} onOpen={()=>onOpen('coach')}/>}
    <BodyRow store={store} onOpen={()=>onOpen('body')}/>
  </section>;
}
