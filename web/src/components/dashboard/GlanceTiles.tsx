import {useEffect,type CSSProperties,type ReactNode} from 'react';
import {ChevronRight,CircleCheck} from 'lucide-react';
import type {NutritionStore} from '../../useNutritionStore';
import type {AppState,EnergyUnit,GoalProgress,ProgressPeriod,WeightGoalMetric} from '../../types';
import {goalGlance,goalLine,stepBars,targetLine,trendLine,weekBars,wholePercent} from '../../lib/dashboardGlance';
import {number,shortDate} from '../../lib/format';
import {calculateKnownDayAverage,getTodayStepCount,useGoogleHealth} from '../../lib/googleHealth';
import {weekdayIndex} from '../../lib/loggingCalendar';
import {aimAt} from '../../lib/pageTarget';
import {progressPeriodLabel} from '../../lib/progress';
import {displayEnergy,displayWeight,energyLabel,signedWeight,unitsFor,weightLabel} from '../../lib/units';
import {lastSevenDays,weekAverage,weekNutrition} from '../../lib/weekNutrition';
import {workoutPlan} from '../../lib/workouts';
import {Button} from '../ui/Button';
import {RangeTrack} from '../ui/RangeTrack';
import {LineOutline,SkeletonLine,waitingColumns} from '../ui/Skeleton';
import {Sparkline} from '../ui/Sparkline';
import {useArrived} from '../ui/useArrived';
import {useFadeOnChange} from '../ui/useFadeOnChange';
import {WorkoutSegments} from '../WorkoutSegments';
import {BodyTile} from './BodyTile';
import type {Detail} from './DetailPage';
import type {WeightProgress} from './useWeightProgress';
import './glance.css';

/**
 * One measure at a glance: its name, one figure, one line on how that compares, and a small picture without
 * axes. The whole tile opens the page that holds the rest, and its spoken name carries what the picture shows.
 * While it waits, the figure and line are outlines on the same lines; with nothing to show, words say so.
 */
function Tile({kind,name,figure,unit,note,label,attention=false,words=false,waiting=false,onOpen,children}:{kind:string;name:string;figure?:ReactNode;unit?:string;note?:ReactNode;label:string;attention?:boolean;words?:boolean;waiting?:boolean;onOpen:()=>void;children?:ReactNode}){
  const arrived=useArrived(waiting);
  // A newer answer to a figure already on screen is seen changing.
  const figureText=useFadeOnChange<HTMLSpanElement>(`${figure} ${unit??''}`,!waiting);
  const noteText=useFadeOnChange<HTMLElement>(String(note??''),!waiting);
  return <Button presentation="plain" className={`panel glance-tile glance-${kind}`} aria-label={`${waiting?`${name}: loading`:label}. Open details`} aria-busy={waiting||undefined} data-arrived={arrived} onClick={onOpen}>
    <span className="glance-name">{name}{attention&&<span className="glance-dot" aria-hidden="true"/>}<ChevronRight size={16} aria-hidden="true"/></span>
    <span ref={figureText} className={words?'glance-figure glance-words':'glance-figure'}>{waiting?<SkeletonLine width={96} height={18}/>:<><strong>{figure}</strong>{unit&&<> <small>{unit}</small></>}</>}</span>
    <small ref={noteText} className="glance-note">{waiting?<SkeletonLine width={128}/>:note}</small>
    {children&&<span className="glance-plot" aria-hidden="true">{children}</span>}
  </Button>;
}

const NOT_AVAILABLE={words:true,figure:'Not available',note:'Check your connection'} as const;

const share=(name:string,value:number)=>({[name]:value} as CSSProperties);
const LETTERS=['M','T','W','T','F','S','S'];
const letter=(date:string)=>LETTERS[weekdayIndex(date)];

/**
 * The last seven days as columns over their letters, today last, with what they are held against as one line across them.
 * Outlines grow into the real heights once those are known.
 */
function Columns({days,current}:{days:readonly {date:string;status:string;height:number;target?:number|null}[];current:string}){
  const target=targetLine(days);
  return <span className="glance-bars">
    {days.map(day=><span key={day.date} data-status={day.status} data-today={day.date===current||undefined}>
      <span className="glance-column"><i style={share('--share',day.height)}/></span>
      <small>{letter(day.date)}</small>
    </span>)}
    {target&&<svg className="glance-target" viewBox={`0 0 ${days.length} 100`} preserveAspectRatio="none"><path d={target} vectorEffect="non-scaling-stroke"/></svg>}
  </span>;
}

function WeekTile({state,current,energyUnit,checkInDue,onOpen}:{state:AppState;current:string;energyUnit:EnergyUnit;checkInDue:boolean;onOpen:()=>void}){
  const week=weekNutrition(state,current,checkInDue?current:undefined);
  const average=weekAverage(week,current);
  const unit=energyLabel(energyUnit);
  const today=week.at(-1)!;
  const soFar=displayEnergy(today.intake.calories,energyUnit);
  const gap=average.intake.calories==null||average.target.calories==null?null:average.intake.calories-average.target.calories;
  const size=gap==null?'0':displayEnergy(Math.abs(gap),energyUnit);
  const figure=displayEnergy(average.intake.calories,energyUnit);
  const shown=average.days>0
    ?{figure,unit:`${unit} a day`,note:gap==null?'':size==='0'?'On target':`${size} ${gap<0?'under':'over'} target`,
      label:`${figure} ${unit} a day on average${average.target.calories==null?'':`, target ${displayEnergy(average.target.calories,energyUnit)}`}`}
    // Today alone has no average yet, so it speaks for itself against its own target.
    :{figure:soFar,unit:`${unit} today`,note:today.target.calories==null?'':`Target ${displayEnergy(today.target.calories,energyUnit)}`,label:`${soFar} ${unit} today`};
  return <Tile kind="week" name="Last 7 days" {...shown} label={`Last 7 days: ${shown.label}`} onOpen={onOpen}><Columns days={weekBars(week)} current={current}/></Tile>;
}

const PERIOD_WORDS:Record<ProgressPeriod,string>={week:'in 7 days',month:'last month','six-months':'in 6 months',year:'in a year',all:'since the start'};

function WeightTile({store,current,progress,onOpen}:{store:NutritionStore;current:string;progress:WeightProgress;onOpen:()=>void}){
  const units=unitsFor(store.state!.settings);
  const unit=weightLabel(units.weight);
  const {summary}=progress;
  if(!summary&&!progress.error)return <Tile kind="weight" name="Trend weight" waiting label="" onOpen={onOpen}>
    <span className="sparkline"><LineOutline/></span><span className="glance-foot"><small><SkeletonLine width={64} height={9}/></small></span>
  </Tile>;
  const stats=summary?.weight.statistics;
  // An edit that has not reached the server leaves the trend unknown, so the scale speaks for the moment.
  const trend=stats&&!stats.trendPending?stats.latestTrendKg:null;
  const value=trend??stats?.latestKg??null;
  const series=summary?.weight.series??[];
  const line=trendLine(series);
  const name=trend==null?'Weight':'Trend weight';
  const moved=trend==null||stats?.trendChangeKg==null?null:`${signedWeight(stats.trendChangeKg,units.weight)} ${unit}`;
  const scale=series.filter(point=>point.scaleKg!=null).at(-1);
  const kg=displayWeight(value,units.weight,1);
  const shown=value!=null?{figure:kg,unit,note:moved?`${moved} ${PERIOD_WORDS[summary!.period]}`:trend==null?'Latest weigh-in':''}
    :summary?{words:true,figure:'No weigh-ins yet',note:'Your trend starts here'}:NOT_AVAILABLE;
  return <Tile kind="weight" name={name} {...shown} onOpen={onOpen}
    label={value==null?`Weight: ${shown.figure.toLowerCase()}`:`${name}: ${kg} ${unit}${moved?`, ${moved} over ${progressPeriodLabel(summary!.period).toLowerCase()}`:''}`}>
    {line.length>0?<Sparkline points={line}/>:<span className="sparkline is-empty"><LineOutline/></span>}
    {scale&&trend!=null&&<span className="glance-foot"><small>Scale {displayWeight(scale.scaleKg,units.weight,1)} {unit}</small><small data-today={scale.date===current||undefined}>{scale.date===current?'Today':shortDate(scale.date)}</small></span>}
  </Tile>;
}

function StepsTile({store,current,onOpen}:{store:NutritionStore;current:string;onOpen:()=>void}){
  const {state:health,loading,failed}=useGoogleHealth();
  const linked=health.status==='connected'||health.status==='reconnect_required';
  const dates=lastSevenDays(current);
  const waiting=!linked&&loading;
  const days=dates.map(date=>({date,count:getTodayStepCount(health.days,date)}));
  const known=days.flatMap(day=>day.count==null?[]:[day.count]);
  const average=calculateKnownDayAverage(days,current);
  const columns=waiting?waitingColumns(dates):stepBars(days,average);
  const count=days.at(-1)!.count;
  const attention=linked&&(health.status==='reconnect_required'||Boolean(health.warningMessage)||health.freshness==='stale');
  // Without steps the page behind the tile is still where activity is connected.
  const name=waiting||linked?'Steps today':store.state!.workoutConnected?'Steps':'Activity';
  const shown=!linked?failed?NOT_AVAILABLE:{words:true,figure:'Not connected',note:'Connect Google Health'}
    :known.length?{figure:number(count),note:average==null?'':`${number(average)} daily average`}
    :{words:true,figure:'No steps yet',note:'Waiting for a sync'};
  return <Tile kind="activity" name={name} {...(waiting?{}:shown)} waiting={waiting} attention={attention} onOpen={onOpen}
    label={`${name}: ${known.length&&linked?count==null?'none recorded yet':number(count):shown.figure!.toLowerCase()}${attention?', needs attention':''}`}>
    <Columns days={columns} current={current}/>
  </Tile>;
}

function WorkoutsTile({store,current,onOpen}:{store:NutritionStore;current:string;onOpen:()=>void}){
  const loadWorkouts=store.loadTrainingSummaries;
  useEffect(()=>{void loadWorkouts?.();},[loadWorkouts]);
  const state=store.state!;
  const {items,progress,next}=workoutPlan(state.trainingSummaries??[],current);
  const open=()=>{aimAt('workouts');onOpen();};
  const waiting=!items.length&&!store.trainingResolved&&!state.trainingSyncedAt&&!store.trainingError;
  const count=progress?`${progress.done} of ${progress.total} done`:'';
  const shown=items.length?{
    figure:next?.workoutName??(progress?'All done':items.at(-1)!.workoutName),
    note:next?next.status==='in_progress'?'In progress':'Up next':progress?'Nothing left this week':`Done ${shortDate(items.at(-1)!.localDate)}`}
    :store.trainingError?NOT_AVAILABLE:{figure:'None planned',note:'Nothing in the last 7 days'};
  return <Tile kind="workouts" name="Workouts" words {...shown} waiting={waiting} onOpen={open}
    label={`Workouts: ${items.length?`${shown.figure}, ${shown.note.toLowerCase()}`:shown.figure.toLowerCase()}${count?`, ${count}`:''}`}>
    {waiting?<><span className="workout-segments">{[0,1,2,3].map(index=><i key={index} className="skeleton-block"/>)}</span><small><SkeletonLine width={64}/></small></>
      :progress?<><WorkoutSegments items={items}/><small>{count}</small></>
      // An unbroken track: no days are planned to count.
      :!items.length&&<span className="workout-segments"><i/></span>}
  </Tile>;
}

export type DashboardGoal={
  progress:GoalProgress;
  /** The weight this goal is judged by. */
  metric:WeightGoalMetric;
  /** The day it was completed, once it was. */
  endedOn?:string|null;
  /** The way to the next goal, once this one is over and the calorie ring does not ask for it. */
  onNext?:()=>void;
};

/**
 * The goal: what is left, what has changed and the pace as rows, then the bar between both ends. The plan behind it is
 * on Coach. Once it is over the card tells what came of it over a full bar, while the calorie ring asks for the next goal;
 * where the ring has gone back to calories, the card asks in the bar's place.
 */
function GoalTile({goal:{progress,metric,endedOn,onNext},store,current,onOpen}:{goal:DashboardGoal;store:NutritionStore;current:string;onOpen:()=>void}){
  const units=unitsFor(store.state!.settings);
  const {text}=goalLine(progress,units,metric);
  const {goalRatePercent,phaseStart}=store.state!.profile??{};
  const weight=progress.trendWeight??progress.scaleWeight??progress.startWeight;
  const {figure,unit,percent,ends,range,facts}=goalGlance(progress,units,{current,phaseStart,endedOn,metric,
    weeklyPaceKg:goalRatePercent&&weight!=null?weight*goalRatePercent/100:null});
  const figureText=useFadeOnChange<HTMLSpanElement>(`${figure} ${unit??''} ${percent??''}`);
  const rows=facts.map(({label,value})=><span key={label}><small>{label}</small><strong>{value}</strong></span>);
  if(onNext)return <section className="panel glance-tile glance-goal is-over" aria-labelledby="dashboard-goal-over">
    <span className="glance-name">Goal</span>
    <h3 id="dashboard-goal-over" className="glance-figure glance-words"><strong>{figure}</strong><CircleCheck className="goal-check" size={22} aria-hidden="true"/></h3>
    {rows.length>0&&<span className="goal-facts">{rows}</span>}
    <Button variant="secondary" fullWidth onClick={onNext}>Choose next goal</Button>
  </section>;
  return <Button presentation="plain" className="panel glance-tile glance-goal" aria-label={`${text}${percent==null?'':`, ${wholePercent(percent)} done`}. Open Coach`} onClick={onOpen}>
    <span className="glance-name">Goal<ChevronRight size={16} aria-hidden="true"/></span>
    <span ref={figureText} className={unit?'glance-figure':'glance-figure glance-words'}><strong>{figure}</strong>{unit&&<> <small>{unit}</small></>}{percent!=null&&percent<100&&<small className="goal-share">{wholePercent(percent)}</small>}{range&&<small className="goal-share">{range.label}</small>}</span>
    {rows.length>0&&<span className="goal-facts" aria-hidden="true">{rows}</span>}
    {range&&<RangeTrack {...range}/>}
    {percent!=null&&<span className="goal-track" aria-hidden="true">
      <span className="glance-track"><i style={share('--share',percent/100)}/></span>
      {ends&&<span className="glance-foot"><small>{ends[0]}</small><small>{ends[1]}</small></span>}
    </span>}
  </Button>;
}

/** Everything on the Dashboard besides today: one figure each, how it compares, and a way to the rest. */
export function GlanceTiles({store,current,energyUnit,checkInDue,weight,goal,onOpen}:{store:NutritionStore;current:string;energyUnit:EnergyUnit;checkInDue:boolean;weight:WeightProgress;goal:DashboardGoal|null;onOpen:(page:Detail|'body'|'coach')=>void}){
  const state=store.state!;
  // Known from the diary itself, so the row is there from the first frame.
  const workouts=Boolean(state.workoutConnected||state.trainingSummaries?.length);
  return <section className="glance" aria-labelledby="dashboard-glance-title">
    <h2 id="dashboard-glance-title" className="sr-only">At a glance</h2>
    {goal&&<GoalTile goal={goal} store={store} current={current} onOpen={()=>onOpen('coach')}/>}
    <WeekTile state={state} current={current} energyUnit={energyUnit} checkInDue={checkInDue} onOpen={()=>onOpen('energy')}/>
    <WeightTile store={store} current={current} progress={weight} onOpen={()=>onOpen('weight')}/>
    <StepsTile store={store} current={current} onOpen={()=>onOpen('activity')}/>
    {workouts&&<WorkoutsTile store={store} current={current} onOpen={()=>onOpen('activity')}/>}
    <BodyTile store={store} onOpen={()=>onOpen('body')}/>
  </section>;
}
