import {Check,Dumbbell,LoaderCircle} from 'lucide-react';
import type {CoachingSettings,TrainingSummary} from '../types';
import {shortDate,today,weekdayShort} from '../lib/format';
import {displayWeight,unitsFor,weightLabel} from '../lib/units';
import {workoutDone,workoutPlan} from '../lib/workouts';
import {Button} from './ui/Button';
import {CardFeedback} from './ui/CardFeedback';
import {EmptyState} from './ui/EmptyState';
import {SkeletonBlock} from './ui/Skeleton';
import {SyncedAt} from './ui/SyncedAt';
import {WorkoutSegments} from './WorkoutSegments';
import './workouts.css';

type RowState='done'|'active'|'next'|'planned';

function WorkoutRow({item,state,weightUnit}:{item:TrainingSummary;state:RowState;weightUnit:'kg'|'lb'}){
  const date=item.actualDate??(item.programPosition!=null&&!item.finishedAt?null:item.localDate);
  const unit=weightLabel(weightUnit);
  const metrics:[string,string,string?][]=[
    ...(item.workingSetCount>0?[[item.workingSetCount===1?'Set':'Sets',String(item.workingSetCount)] as [string,string]]:[]),
    ...(item.externalVolumeKg!=null?[[`Volume (${unit})`,displayWeight(item.externalVolumeKg,weightUnit,0),'External volume'] as [string,string,string]]:[]),
    ...(item.systemVolumeKg!=null?[[`System (${unit})`,displayWeight(item.systemVolumeKg,weightUnit,0),'System volume (including body weight)'] as [string,string,string]]:[]),
    ...(item.averageRpe!=null?[['Avg RPE',item.averageRpe.toFixed(1),'Average RPE'] as [string,string,string]]:[]),
  ];
  const muscles=item.muscleGroups.join(', ');
  return <li className="workout-row" data-state={state}>
    <span className="workout-mark" aria-hidden="true">{state==='done'?<Check size={15} strokeWidth={2.75}/>:state==='active'?<i/>:item.programPosition!=null?item.programPosition:<Dumbbell size={14}/>}</span>
    <div className="workout-copy">
      <strong>{item.workoutName}</strong>
      {/* A planned day has no calendar date, so it shows none rather than today's. */}
      {state==='done'
        ?<small><span className="sr-only">Completed</span>{date&&<time dateTime={date}>{weekdayShort(date)}, {shortDate(date)}</time>}{muscles&&` · ${muscles}`}</small>
        :state==='active'
        ?<small className="workout-active">In progress</small>
        :(muscles||item.status==='scheduled')&&<small>{[item.status==='scheduled'&&item.programPosition==null?shortDate(item.localDate):'',muscles].filter(Boolean).join(' · ')}</small>}
    </div>
    {state==='next'&&<span className="workout-next">Up next</span>}
    {metrics.length>0&&<dl className="training-summary-metrics">{metrics.map(([label,value,title])=><div key={label} className="training-metric" title={title}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
  </li>;
}

/** Workouts from the Workout app: how far along the week is, then each day in order. */
export function TrainingSummaryCard({summaries,settings,timeZone,syncedAt,workoutConnected,warning,loading=false,resolved=true,error,onOpenSettings,onRetry}:{
  summaries?:TrainingSummary[];
  settings?:CoachingSettings;
  timeZone?:string|null;
  syncedAt?:string|null;
  workoutConnected?:boolean;
  warning?:string|null;
  loading?:boolean;
  /** False until a live read has answered; the bootstrap warning is only the last stored outcome. */
  resolved?:boolean;
  error?:string|null;
  onOpenSettings?:()=>void;
  onRetry?:()=>void;
}){
  const all=summaries??[];
  const connected=workoutConnected??all.length>0;
  const {items,progress,next}=workoutPlan(all,today(timeZone??undefined));
  const weightUnit=unitsFor(settings).weight;
  const feedbackMessage=error??(resolved?warning:null);
  // Until the first answer the connection itself is unknown, so say so rather than claim "not connected".
  // Once any answer is known (live, or a stored sync time), refreshes stay quiet instead of
  // swapping a settled "No workouts" for a spinner on every background read.
  const settled=resolved||Boolean(syncedAt)||items.length>0;
  const pending=!settled&&workoutConnected!==false;
  const stateOf=(item:TrainingSummary):RowState=>workoutDone(item)?'done':item.status==='in_progress'?'active':item===next?'next':'planned';
  return <section className="panel dashboard-wide-card training-summary" aria-labelledby="training-summary-title">
    <div className="dashboard-card-head">
      <h2 id="training-summary-title" className="dashboard-card-title">Workouts</h2>
      <SyncedAt at={items.length||connected?syncedAt:null} timeZone={timeZone}>
        {loading&&settled&&<span className="training-refreshing-tag" role="status"><LoaderCircle size={12} className="spin" aria-hidden="true"/> Refreshing…</span>}
      </SyncedAt>
    </div>
    {feedbackMessage&&<CardFeedback tone="warning" title="Workout sync needs attention" message={feedbackMessage} action={onRetry?{label:'Retry',onClick:onRetry}:undefined}/>}
    {pending?<div className="workout-list" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{connected?'Loading workouts':'Checking Workout connection'}</span>
      {[0,1,2].map(index=><div key={index} className="workout-row" aria-hidden="true">
        <SkeletonBlock width={28} height={28} radius={999}/>
        <SkeletonBlock width={`${44+index*12}%`} height={16}/>
      </div>)}
    </div>
    :!items.length?<EmptyState
      icon={Dumbbell}
      title={connected?'No workouts':'Workout not connected'}
      description={connected?'Nothing up next or logged in the past 7 days.':'Connect it to see your training here.'}
      action={!connected&&onOpenSettings&&<Button variant="secondary" onClick={onOpenSettings}>Open connected apps</Button>}
    />
    :<>
      {progress&&<div className="workout-progress">
        <p><strong>{progress.done} of {progress.total}</strong> done</p>
        <WorkoutSegments items={items}/>
      </div>}
      <ol className="workout-list">{items.map((item,index)=><WorkoutRow key={item.id||`${item.localDate}-${item.workoutName}-${index}`} item={item} state={stateOf(item)} weightUnit={weightUnit}/>)}</ol>
    </>}
  </section>;
}
