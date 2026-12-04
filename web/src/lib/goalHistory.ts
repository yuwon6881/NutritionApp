import type {CoachResult,GoalHistorySnapshot,Plan,WeightGoalMetric} from '../types';

export type GoalHistoryStatus='active'|'completed'|'changed';

export type GoalHistoryEntry={
  /** Date of the first accepted plan under this goal. */
  startDate:string;
  goal:string;
  startKg:number|null;
  /** Weight at the last accepted plan under this goal, by the chosen weight metric. */
  endKg:number|null;
  status:GoalHistoryStatus;
  /** Date the goal was completed or replaced; absent while it is still being pursued. */
  endDate?:string;
};

export const goalLabel=(goal:string)=>goal==='lose'?'Fat loss':goal==='gain'?'Bulking':'Maintenance';

function snapshot(plan:Plan):GoalHistorySnapshot|null{
  let result:CoachResult;
  try{result=JSON.parse(plan.resultJson) as CoachResult;}catch{return null;}
  const progress=result.goalProgress;
  const goal=progress?.goal??result.effectiveGoal;
  if(!goal)return null;
  return {date:plan.date,goal,profileRevision:plan.profileRevision??0,startKg:progress?.startWeight??null,
    trendKg:progress?.trendWeight??null,scaleKg:progress?.scaleWeight??null,complete:Boolean(result.phaseComplete||progress?.complete)};
}

const sameGoal=(left:GoalHistorySnapshot,right:GoalHistorySnapshot)=>left.goal===right.goal&&left.profileRevision===right.profileRevision&&(left.startKg==null||right.startKg==null||Math.abs(left.startKg-right.startKg)<0.05);

/**
 * Collapses accepted plans into one entry per goal period. A period ends when the goal or its start
 * weight changes, or when the plan reports the goal complete. Returned newest first.
 */
export function buildGoalHistory(plans:readonly Plan[],metric:WeightGoalMetric='scale',history?:readonly GoalHistorySnapshot[]):GoalHistoryEntry[]{
  // Older caches have only the recent plans, newest first. Preserve same-day acceptance order.
  const snapshots=history??[...plans].reverse().map(snapshot)
    .filter((item):item is GoalHistorySnapshot=>item!==null).sort((left,right)=>left.date.localeCompare(right.date));
  const weight=(item:GoalHistorySnapshot)=>metric==='trend'?item.trendKg??item.scaleKg:item.scaleKg??item.trendKg;
  const periods:GoalHistorySnapshot[][]=[];
  for(const item of snapshots){
    const current=periods.at(-1);
    if(current&&sameGoal(current[0],item))current.push(item);else periods.push([item]);
  }
  const entries=periods.map((period,index):GoalHistoryEntry=>{
    const first=period[0];
    const next=periods[index+1];
    const recorded=first.completedOn;
    const completion=recorded&&recorded>=first.date&&(!next||recorded<=next[0].date)?recorded:period.find(item=>item.complete)?.date;
    const lastWithWeight=[...period].reverse().find(item=>(!completion||item.date<=completion)&&weight(item)!=null);
    const base={
      startDate:first.date,
      goal:first.goal,
      // The recorded start weight is a scale reading; a trend period starts from the trend at its first plan so both ends share one metric.
      startKg:(metric==='trend'?period.find(item=>item.trendKg!=null)?.trendKg:undefined)??period.find(item=>item.startKg!=null)?.startKg??weight(first),
      endKg:lastWithWeight?weight(lastWithWeight):null
    };
    if(completion)return {...base,status:'completed',endDate:completion};
    if(next)return {...base,status:'changed',endDate:next[0].date};
    return {...base,status:'active'};
  });
  // A plan re-accepted the same day (for example a profile edit right after onboarding)
  // replaces the earlier one before any of it was pursued, so it is not a period of its own.
  return entries.filter(entry=>!(entry.status==='changed'&&entry.endDate===entry.startDate)).reverse();
}

/**
 * Resolves the terminal weight to display for a goal period. The active goal shows the latest weight
 * by the chosen metric, because the last accepted plan only holds a snapshot from its check-in; it
 * falls back to that snapshot when no current weight is known. Finished periods keep their recorded end.
 */
export function currentEndKg(entry:GoalHistoryEntry,latestKg?:number|null):number|null{
  if(entry.status!=='active')return entry.endKg;
  return typeof latestKg==='number'&&Number.isFinite(latestKg)?latestKg:entry.endKg;
}
