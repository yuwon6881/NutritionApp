import type {TrainingSummary} from '../types';
import {readableDate} from './format';
import {shiftIsoDate} from './loggingCalendar';

const UP_NEXT_LIMIT=3;
const LIST_LIMIT=8;
const RECENT_DAYS=7;

export type WorkoutPlan={
  /** What the list shows: the program's days in their order, else recent sessions and what is next. */
  items:TrainingSummary[];
  /** The program week's days done and in all; null when the list is not a program week. */
  progress:{done:number;total:number}|null;
  /** The session under way, else the first one still to do. */
  next:TrainingSummary|null;
};

export const workoutDone=(item:TrainingSummary)=>item.status==='completed'||Boolean(item.finishedAt);

/** One entry per program day, the session under way or finished before the one still planned. */
function programDays(summaries:readonly TrainingSummary[]):TrainingSummary[]{
  const days=new Map<number,TrainingSummary>();
  for(const item of summaries){
    if(item.programPosition==null)continue;
    const existing=days.get(item.programPosition);
    if(!existing
      ||item.status==='in_progress'
      ||(item.status==='completed'&&existing.status!=='in_progress')
      ||(item.finishedAt&&!existing.finishedAt))days.set(item.programPosition,item);
  }
  return [...days.values()].sort((left,right)=>left.programPosition!-right.programPosition!);
}

/** Without program positions the list reads like the week: recent sessions, one under way, then what is next. */
function recentAndNext(summaries:readonly TrainingSummary[],today:string):TrainingSummary[]{
  const active=summaries.filter(item=>item.status==='in_progress');
  const upNext=summaries.filter(item=>item.status==='upcoming').slice(0,UP_NEXT_LIMIT);
  const recorded=summaries
    .filter(item=>item.status!=='upcoming'&&item.status!=='in_progress'&&item.localDate>=shiftIsoDate(today,-RECENT_DAYS))
    .sort((left,right)=>right.localDate.localeCompare(left.localDate)||(right.finishedAt??'').localeCompare(left.finishedAt??'')||left.workoutName.localeCompare(right.workoutName))
    .slice(0,Math.max(0,LIST_LIMIT-active.length-upNext.length))
    .reverse();
  return [...recorded,...active,...upNext];
}

/** The Workout app's sessions as one short list, how far along its week is, and what comes next. */
export function workoutPlan(summaries:readonly TrainingSummary[],today:string):WorkoutPlan{
  const program=programDays(summaries);
  const items=program.length?program:recentAndNext(summaries,today);
  return {
    items,
    progress:program.length?{done:program.filter(workoutDone).length,total:program.length}:null,
    next:items.find(item=>item.status==='in_progress')??items.find(item=>!workoutDone(item))??null,
  };
}

/** When a connected app last answered, in the person's time zone: "today at 10:10 AM"; null when unknown. */
export function syncedLabel(syncedAt:string|null|undefined,timeZone:string,today:string):string|null{
  const stamp=syncedAt?new Date(syncedAt):null;
  if(!stamp||!Number.isFinite(stamp.getTime()))return null;
  const day=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(stamp);
  const name=day===today?'today':day===shiftIsoDate(today,-1)?'yesterday':readableDate(day);
  return `${name} at ${stamp.toLocaleTimeString(undefined,{timeZone,hour:'numeric',minute:'2-digit'})}`;
}
