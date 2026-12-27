import type {AppState,CoachResult} from '../types';

const shift=(date:string,days:number)=>new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10);

export function weekStart(date:string){
  const day=new Date(`${date}T00:00:00Z`).getUTCDay();
  return shift(date,-((day+6)%7));
}

export function periodStart(date:string,weekday=1){
  const day=new Date(`${date}T00:00:00Z`).getUTCDay();
  return shift(date,-((day-weekday+7)%7));
}

export function nextOccurrence(date:string,weekday:number){
  const day=new Date(`${date}T00:00:00Z`).getUTCDay();
  return shift(date,(weekday-day+7)%7);
}

export function nextOccurrenceAfter(date:string,weekday:number){
  const next=nextOccurrence(date,weekday);
  return next>date?next:shift(next,7);
}

export type CheckInSchedule={due:boolean;nextDate:string;daysUntil:number;declined:boolean};

const daysBetween=(from:string,to:string)=>Math.max(0,Math.round((Date.parse(to)-Date.parse(from))/86400000));

/**
 * Resolve the same cadence state used by the coach into a displayable countdown.
 * Date-only values are deliberate: the profile timezone is already applied by today(),
 * and a check-in becomes available for the whole selected local day.
 */
export function checkInSchedule(state:Pick<AppState,'plans'|'profileRevision'|'checkIns'|'settings'>,current:string):CheckInSchedule{
  const plans=state.plans.filter(plan=>!plan.deleted).sort((a,b)=>b.revision-a.revision);
  const last=plans[0];
  const weekday=state.settings?.checkInWeekday??1;
  if(!last)return {due:false,nextDate:current,daysUntil:0,declined:false};
  if(last.profileRevision!==state.profileRevision)return {due:true,nextDate:current,daysUntil:0,declined:false};

  const currentPeriod=periodStart(current,weekday);
  const declined=(state.checkIns??[]).some(checkIn=>!checkIn.deleted&&checkIn.weekStart===currentPeriod&&(checkIn.checkInWeekday??1)===weekday&&checkIn.decision==='declined');
  if(declined){
    const next=nextOccurrenceAfter(current,weekday);
    return {due:false,nextDate:next,daysUntil:daysBetween(current,next),declined:true};
  }

  const cadenceChanged=(last.cadenceRevision??0)!==(state.settings?.cadenceRevision??0)||last.checkInWeekday!=null&&last.checkInWeekday!==weekday;
  const next=cadenceChanged
    ?nextOccurrenceAfter(state.settings?.cadenceChangedDate??state.settings?.changedDate??last.date,weekday)
    // Mirrors CheckInWeek.NextCheckIn: the first check-in day at least a week after the plan.
    :nextOccurrence(shift(last.date,7),weekday);
  const due=current>=next;
  return {due,nextDate:due?current:next,daysUntil:due?0:daysBetween(current,next),declined:false};
}

export function checkInDue(state:Pick<AppState,'plans'|'profileRevision'|'checkIns'|'settings'>,current:string){
  return checkInSchedule(state,current).due;
}

export {weekStart as mondayWeekStart};

/** A due check-in may change today's and later targets, so those dates show none until it is answered. */
export function targetAwaitsCheckIn(state:Pick<AppState,'plans'|'profileRevision'|'checkIns'|'settings'>,date:string,current:string){
  return date>=current&&checkInDue(state,current);
}

/**
 * The check-in as the Dashboard and the pages behind it treat it. While one is `ready` the calorie target may
 * change, so it stays hidden until the check-in is accepted or declined, which recomputes the schedule. A
 * finished goal that waits for its successor comes first.
 */
export function openCheckIn(state:AppState,current:string):{schedule?:CheckInSchedule;ready:boolean}{
  const accepted=state.plans.find(plan=>!plan.deleted);
  if(!state.profile||!accepted)return {ready:false};
  const schedule=checkInSchedule(state,current);
  const decision=state.phaseDecisions?.find(item=>item.profileRevision===state.profileRevision&&!item.deleted);
  const choosingNextGoal=decision?.decision==='completed'&&state.profile.goal!=='maintain'&&(JSON.parse(accepted.resultJson) as CoachResult).phaseComplete!==true;
  const loaded=current>=state.start&&current<=state.end;
  return {schedule,ready:schedule.due&&loaded&&!choosingNextGoal};
}
