import type {ReactNode} from 'react';
import type {NutritionStore} from '../../useNutritionStore';
import {openCheckIn} from '../../lib/checkIn';
import {today} from '../../lib/format';
import {unitsFor} from '../../lib/units';
import {useProgressSummary} from '../../useProgressSummary';
import {BlockCardSkeleton,ChartCardSkeleton,WeighInListSkeleton} from '../ui/ChartSkeletons';
import {lazyCard} from '../ui/LazyCard';
import {PageTitle} from '../ui/PageBack';
import {HistoryNotice} from './HistoryNotice';
import {useSavedPeriod} from './useSavedPeriod';
import {useWeightProgress} from './useWeightProgress';

/** The pages behind the Dashboard's tiles: everything about one measure, away from the first look. */
export type Detail='energy'|'weight'|'activity';
export const isDetail=(page:string):page is Detail=>page==='energy'||page==='weight'||page==='activity';

// Each card's code loads when its page opens; one that cannot be downloaded fails alone.
const WeekNutritionCard=lazyCard({
  name:'WeekNutritionCard',
  title:'Last 7 days',
  outline:<BlockCardSkeleton title="Last 7 days" className="week-nutrition" height={[201,236,135]}/>,
  load:()=>import('./WeekNutritionCard').then(module=>module.WeekNutritionCard),
});
const HabitCalendar=lazyCard({
  name:'HabitCalendars',
  title:'Calendar',
  outline:({kind})=><BlockCardSkeleton title={kind==='food'?'Food logging':'Weigh-ins'} className="habit-calendar" height={[15,20,16]}/>,
  load:()=>import('../habits/HabitCalendars').then(module=>module.HabitCalendar),
});
const WeightProgressCard=lazyCard({
  name:'WeightProgressCard',
  title:'Weight',
  outline:<ChartCardSkeleton title="Progress" figures={2} kind="line"/>,
  load:()=>import('./WeightProgressCard').then(module=>module.WeightProgressCard),
});
const WeightHistoryCard=lazyCard({
  name:'WeightHistoryCard',
  title:'Latest weigh-ins',
  outline:<WeighInListSkeleton/>,
  load:()=>import('./WeightHistoryCard').then(module=>module.WeightHistoryCard),
});
const EnergyProgressCard=lazyCard({
  name:'EnergyProgressCard',
  title:'Energy',
  outline:<ChartCardSkeleton title="Progress" long cells={3}/>,
  load:()=>import('./EnergyProgressCard').then(module=>module.EnergyProgressCard),
});
const ActivityCards=lazyCard({
  name:'ActivityCards',
  title:'Activity',
  outline:<div className="activity-cards"><ChartCardSkeleton title="Steps" long height={196} views={false}/><BlockCardSkeleton title="Workouts" height={220}/></div>,
  load:()=>import('./ActivityCards').then(module=>module.ActivityCards),
});

/** Fetches the pages' code while the Dashboard is idle, so a tile opens on its cards and not on their outlines. */
export function preloadDetails(){
  for(const card of [WeekNutritionCard,HabitCalendar,WeightProgressCard,WeightHistoryCard,EnergyProgressCard,ActivityCards])card.preload();
}

type DetailProps={store:NutritionStore;onBack:()=>void;onSettings?:()=>void;onLogWeight?:(trigger?:HTMLElement|null)=>void};

function Shell({detail,title,onBack,notice,children}:{detail:Detail;title:string;onBack:()=>void;notice?:ReactNode;children:ReactNode}){
  return <>
    <header className="page-heading photo-view-heading detail-heading">
      <PageTitle back="Back to Dashboard" onBack={onBack}><h1 data-page-heading tabIndex={-1}>{title}</h1></PageTitle>
    </header>
    {notice}
    <div className={`dashboard-cards detail-cards detail-${detail}`}>{children}</div>
  </>;
}

/** What was eaten: the last seven days against their targets, the days with food logged, and energy over time. */
function EnergyDetail({store,onBack}:DetailProps){
  const state=store.state!;
  const date=today(state.profile?.timeZone);
  const [period,onPeriod]=useSavedPeriod(store,'energyPeriod');
  const progress=useProgressSummary(store,period);
  return <Shell detail="energy" title="Energy" onBack={onBack} notice={<HistoryNotice store={store} history={progress}/>}>
    <WeekNutritionCard state={state} current={date} energyUnit={unitsFor(state.settings).energy} checkInDue={openCheckIn(state,date).ready}/>
    <HabitCalendar kind="food" state={state} current={date}/>
    <EnergyProgressCard store={store} period={period} onPeriod={onPeriod} progress={progress}/>
  </Shell>;
}

/** Weight over time, the weigh-ins behind it, and the days that have one. */
function WeightDetail({store,onBack,onLogWeight}:DetailProps){
  const state=store.state!;
  const [period,onPeriod]=useSavedPeriod(store,'weightPeriod');
  const progress=useWeightProgress(store,period);
  return <Shell detail="weight" title="Weight" onBack={onBack} notice={<HistoryNotice store={store} history={progress}/>}>
    <WeightProgressCard store={store} period={period} onPeriod={onPeriod} progress={progress} onLogWeight={onLogWeight}/>
    <WeightHistoryCard store={store} progress={progress} onLogWeight={onLogWeight}/>
    <HabitCalendar kind="weight" state={state} current={today(state.profile?.timeZone)}/>
  </Shell>;
}

/** Steps and workouts from the connected apps, side by side. */
function ActivityDetail({store,onBack,onSettings}:DetailProps){
  return <Shell detail="activity" title="Activity" onBack={onBack}>
    <ActivityCards store={store} onSettings={onSettings}/>
  </Shell>;
}

export function DetailPage({detail,...props}:DetailProps&{detail:Detail}){
  return detail==='energy'?<EnergyDetail {...props}/>:detail==='weight'?<WeightDetail {...props}/>:<ActivityDetail {...props}/>;
}
