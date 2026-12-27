import {ArrowLeft} from 'lucide-react';
import type {ReactNode} from 'react';
import type {NutritionStore} from '../../useNutritionStore';
import {openCheckIn} from '../../lib/checkIn';
import {today} from '../../lib/format';
import {shouldShowDashboardSteps,useGoogleHealth} from '../../lib/googleHealth';
import {unitsFor} from '../../lib/units';
import {useProgressSummary} from '../../useProgressSummary';
import {DashboardSteps} from '../DashboardSteps';
import {Button} from '../ui/Button';
import {ChartCardSkeleton,WeighInListSkeleton} from '../ui/ChartSkeletons';
import {lazyCard} from '../ui/LazyCard';
import {HistoryNotice} from './HistoryNotice';
import {useSavedPeriod} from './useSavedPeriod';
import {useWeightProgress} from './useWeightProgress';

/** The pages behind the Dashboard's tiles: everything about one measure, away from the first look. */
export type Detail='energy'|'weight'|'activity';
export const isDetail=(page:string):page is Detail=>page==='energy'||page==='weight'||page==='activity';

// Each card's code loads when its page opens; one that cannot be downloaded fails alone.
const WeekNutritionCard=lazyCard({
  name:'WeekNutritionCard',
  title:'This week',
  outline:<ChartCardSkeleton title="This week" figures={4} period={false}/>,
  load:()=>import('./WeekNutritionCard').then(module=>module.WeekNutritionCard),
});
const HabitCalendar=lazyCard({
  name:'HabitCalendars',
  title:'Calendar',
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
  outline:<ChartCardSkeleton title="Progress" cells={3}/>,
  load:()=>import('./EnergyProgressCard').then(module=>module.EnergyProgressCard),
});
const ActivityCard=lazyCard({
  name:'ActivityCard',
  title:'Activity',
  outline:<ChartCardSkeleton title="Activity" height={196} period={false}/>,
  load:()=>import('./ActivityCard').then(module=>module.ActivityCard),
});

type DetailProps={store:NutritionStore;onBack:()=>void;onSettings?:()=>void;onLogWeight?:(trigger?:HTMLElement|null)=>void};

function Shell({detail,title,onBack,action,notice,children}:{detail:Detail;title:string;onBack:()=>void;action?:ReactNode;notice?:ReactNode;children:ReactNode}){
  return <>
    <header className="page-heading photo-view-heading detail-heading">
      <div className="subpage-header-title">
        <Button variant="tertiary" size="sm" className="subpage-back-button" onClick={onBack}><ArrowLeft size={16} aria-hidden="true"/>Back to Dashboard</Button>
        <h1 data-page-heading tabIndex={-1}>{title}</h1>
      </div>
      {action}
    </header>
    {notice}
    <div className={`dashboard-cards detail-cards detail-${detail}`}>{children}</div>
  </>;
}

/** What was eaten: this week against its targets, the days with food logged, and energy over time. */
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

/** Steps and workouts from the connected apps; today's steps open their sync details and calculator. */
function ActivityDetail({store,onBack,onSettings}:DetailProps){
  const {state:health,loading}=useGoogleHealth();
  const steps=shouldShowDashboardSteps(health,loading)
    &&<DashboardSteps store={store} health={health} todayDate={today(store.state!.profile?.timeZone)} onOpenSettings={onSettings}/>;
  return <Shell detail="activity" title="Activity" onBack={onBack} action={steps}>
    <ActivityCard store={store} onSettings={onSettings}/>
  </Shell>;
}

export function DetailPage({detail,...props}:DetailProps&{detail:Detail}){
  return detail==='energy'?<EnergyDetail {...props}/>:detail==='weight'?<WeightDetail {...props}/>:<ActivityDetail {...props}/>;
}
