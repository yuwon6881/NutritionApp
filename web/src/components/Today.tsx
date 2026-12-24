import {lazy,Suspense,useEffect,useMemo,useState} from 'react';
import type {NutritionStore} from '../useNutritionStore';
import type {CoachResult} from '../types';
import {today} from '../lib/format';
import {liveGoalProgress,mergeGoalProgress} from '../lib/goalProgress';
import {planForDate,targetsForDate} from '../lib/dailyTargets';
import {GoalReachedBanner} from './GoalReachedBanner';
import {goalNeedsDecision} from '../lib/goalDecision';
const GoalReachedDialog=lazy(()=>import('./GoalReachedDialog').then(module=>({default:module.GoalReachedDialog})));
import {GoalSummary} from './GoalSummary';
import {checkInSchedule} from '../lib/checkIn';
import {CheckInDialog} from './CheckInDialog';
import {unitsFor} from '../lib/units';
import {shouldShowDashboardSteps,useGoogleHealth} from '../lib/googleHealth';
import {DashboardSteps} from './DashboardSteps';
import {HabitCalendars} from './habits/HabitCalendars';
import {DashboardSkeleton} from './ui/Skeleton';
import {ChartCardSkeleton,WeighInListSkeleton} from './ui/ChartSkeletons';
import {useOnlineStatus} from './ui/useOnlineStatus';
import {TodayNutritionCard} from './dashboard/TodayNutritionCard';
import {WeekNutritionCard} from './dashboard/WeekNutritionCard';
import type {ProgressPeriod} from '../types';
import {useWeightProgress} from './dashboard/useWeightProgress';
import {BodyHubSkeleton} from './body/BodyHubSkeleton';
import {CardFeedback} from './ui/CardFeedback';
import {lazyCard} from './ui/LazyCard';
import type {BodyRoot} from './PhysiquePhotos';
import {MissedDaysCard} from './dashboard/MissedDaysCard';
import {useProgressSummary} from '../useProgressSummary';

// The chart cards are the heaviest part of the Dashboard and sit below the fold, so their code loads after the first paint.
const WeightProgressCard=lazyCard({
  name:'WeightProgressCard',
  title:'Weight',
  outline:<ChartCardSkeleton title="Weight" figures={2} kind="line"/>,
  load:()=>import('./dashboard/WeightProgressCard').then(module=>module.WeightProgressCard),
});
const EnergyProgressCard=lazyCard({
  name:'EnergyProgressCard',
  title:'Energy',
  outline:<ChartCardSkeleton title="Energy" cells={3}/>,
  load:()=>import('./dashboard/EnergyProgressCard').then(module=>module.EnergyProgressCard),
});
const BodyHub=lazyCard({
  name:'PhysiquePhotos',
  title:'Body',
  outline:<BodyHubSkeleton/>,
  load:()=>import('./PhysiquePhotos').then(module=>module.PhysiquePhotos),
});
const ActivityCard=lazyCard({
  name:'ActivityCard',
  title:'Activity',
  outline:<ChartCardSkeleton title="Activity" height={196} period={false}/>,
  load:()=>import('./dashboard/ActivityCard').then(module=>module.ActivityCard),
});
const WeightHistoryCard=lazyCard({
  name:'WeightHistoryCard',
  title:'Latest weigh-ins',
  outline:<WeighInListSkeleton/>,
  load:()=>import('./dashboard/WeightHistoryCard').then(module=>module.WeightHistoryCard),
});

// The landing cascade plays once per launch; returning to the Dashboard uses the page transition only.
let dashboardIntroPlayed=false;

function useDashboardPeriod(store:NutritionStore,key:'weightPeriod'|'energyPeriod'){
  const state=store.state!;
  const saved=state.settings?.[key] as ProgressPeriod|undefined;
  const [period,setPeriod]=useState<ProgressPeriod>(saved??'month');
  useEffect(()=>{if(saved)setPeriod(saved);},[saved]);
  const select=(next:ProgressPeriod)=>{
    setPeriod(next);
    if(next!==saved)void store.mutate({kind:'settings',recordId:state.id,
      expectedRevision:state.settings?.revision??0,data:{[key]:next},delete:false});
  };
  return [period,select] as const;
}

export function Today({store,onCoach,onSettings,onOpenBody,onFoodLog,onLogFood,onLogWeight}:{store:NutritionStore;onCoach:()=>void;onSettings?:()=>void;onOpenBody:(root:BodyRoot)=>void;onFoodLog?:()=>void;onLogFood?:(trigger?:HTMLElement|null)=>void;onLogWeight?:(trigger?:HTMLElement|null)=>void}){
  const state=store.state!;
  const date=today(state.profile?.timeZone);
  const loaded=date>=state.start&&date<=state.end;
  const energyUnit=unitsFor(state.settings).energy;
  // The weight card and its weigh-in list, at the foot of the page, read the same period.
  const [weightPeriod,handleWeightPeriod]=useDashboardPeriod(store,'weightPeriod');
  const weightProgress=useWeightProgress(store,weightPeriod);
  const [energyPeriod,handleEnergyPeriod]=useDashboardPeriod(store,'energyPeriod');
  const energyProgress=useProgressSummary(store,energyPeriod,loaded);
  const historyError=weightProgress.error||energyProgress.error;
  const retryingHistory=Boolean((weightProgress.error&&weightProgress.loading)||(energyProgress.error&&energyProgress.loading));
  const retryHistory=()=>{
    if(weightProgress.error)void weightProgress.retry();
    if(energyProgress.error)void energyProgress.retry();
  };
  const [checkInOpen,setCheckInOpen]=useState(false);
  const [intro]=useState(()=>!dashboardIntroPlayed);
  useEffect(()=>{dashboardIntroPlayed=true;},[]);
  const [checkInRestore,setCheckInRestore]=useState<HTMLElement|null>(null);
  const entries=state.entries.filter(e=>!e.deleted&&e.date===date);
  const savedDay=state.days.find(d=>d.date===date&&!d.deleted);
  const total=entries.reduce((s,e)=>s+e.calories,0);
  const accepted=state.plans.find(p=>!p.deleted);
  const latestPlan:CoachResult|undefined=accepted?JSON.parse(accepted.resultJson):undefined;
  const targets=targetsForDate(planForDate(state,date),date);
  const phaseDecision=state.phaseDecisions?.find(decision=>decision.profileRevision===state.profileRevision&&!decision.deleted);
  const liveProgress=useMemo(()=>liveGoalProgress(state.profile,[...(state.weightTrendSeed??[]),...state.weights.filter(w=>!w.deleted)],date,phaseDecision,state.settings?.weightGoalMetric??'scale'),[state.profile,state.weightTrendSeed,state.weights,date,phaseDecision,state.settings?.weightGoalMetric]);
  const goalProgress=mergeGoalProgress(latestPlan?.goalProgress,liveProgress,phaseDecision);
  const online=useOnlineStatus();
  // A due check-in takes the ring's place: the target may change, so remaining calories stay
  // hidden until the check-in is accepted or declined, which recomputes the schedule.
  const checkIn=state.profile&&accepted?checkInSchedule(state,date):undefined;
  const choosingNextGoal=phaseDecision?.decision==='completed'&&state.profile?.goal!=='maintain'&&latestPlan?.phaseComplete!==true;
  const checkInReady=Boolean(checkIn?.due)&&loaded&&!choosingNextGoal;
  const openCheckIn=(trigger:HTMLElement)=>{setCheckInRestore(trigger);setCheckInOpen(true);};
  // A reached goal waits for the user's decision; its ring replaces the calorie ring until then.
  const goalDecision=loaded&&goalNeedsDecision(goalProgress,state.settings?.weightGoalMetric??'scale');
  const [goalOpen,setGoalOpen]=useState(false);
  const [goalRestore,setGoalRestore]=useState<HTMLElement|null>(null);
  const {state: ghState,loading: ghLoading}=useGoogleHealth();
  // Do not show an integration card while its first status request is unresolved.
  // Once a connection is known, keep the card visible during background refresh so
  // a temporary loading state does not make the dashboard jump.
  const showGoogleHealthSteps = shouldShowDashboardSteps(ghState,ghLoading);
  return <>
    <header className="page-heading"><h1 data-page-heading tabIndex={-1}>Dashboard</h1></header>
    {!store.error&&historyError&&<CardFeedback tone="warning" title={weightProgress.summary||energyProgress.summary?'Saved history shown.':'History unavailable'}
      message={historyError} action={{label:retryingHistory?'Reconnecting…':'Retry connection',onClick:retryHistory,disabled:retryingHistory}}/>}
    {!online&&!store.error&&!historyError&&weightProgress.summary?.weight.historyUnavailable&&<CardFeedback tone="info" message="Showing weigh-ins saved on this device. History unavailable offline."/>}
    <GoalReachedBanner progress={goalProgress} store={store} onChooseGoal={onCoach} action="Open coach"/>
    {!loaded?online
      // Online, today is simply still arriving (a cold start or a waking server): show its shape, not an offline notice.
      ?<DashboardSkeleton heading={false} label="Loading today…"/>
      :<section className="panel">
        <h2>Not stored on this device</h2>
        <p>Connect to load this date.</p>
      </section>:<>
      {state.profile&&<MissedDaysCard store={store} current={date}/>}
      <div className={intro?'dashboard-cards dashboard-intro':'dashboard-cards'}>
      <section className="dashboard-section dashboard-section-today" aria-labelledby="dashboard-today-title">
      <div className="dashboard-section-head">
        <h2 id="dashboard-today-title" className="dashboard-section-title">Today</h2>
        {showGoogleHealthSteps&&<DashboardSteps store={store} health={ghState} todayDate={date} onOpenSettings={onSettings}/>}
      </div>
      <TodayNutritionCard
        store={store}
        entries={entries}
        savedDay={savedDay}
        total={total}
        targets={targets}
        energyUnit={energyUnit}
        intro={intro}
        goalDecision={goalDecision}
        checkIn={checkIn}
        checkInReady={checkInReady}
        onOpenCheckIn={openCheckIn}
        onOpenGoal={trigger=>{setGoalRestore(trigger);setGoalOpen(true);}}
        onFoodLog={onFoodLog}
        onLogFood={onLogFood}
      />
      </section>
      <section className="dashboard-section dashboard-section-habits" aria-labelledby="dashboard-habits-title">
        <h2 id="dashboard-habits-title" className="dashboard-section-title">Habits</h2>
        <HabitCalendars state={state} current={date}/>
      </section>
      <section className="dashboard-section dashboard-section-insights" aria-labelledby="dashboard-insights-title">
      <h2 id="dashboard-insights-title" className="dashboard-section-title">Insights &amp; analytics</h2>
      <WeekNutritionCard state={state} current={date} energyUnit={energyUnit} checkInDue={checkInReady}/>
      <div className="dashboard-insight-pair">
        {goalProgress&&<section className="panel dashboard-goal-panel" aria-labelledby="dashboard-goal-title">
          <GoalSummary progress={goalProgress} units={unitsFor(state.settings)} weightGoalMetric={state.settings?.weightGoalMetric??'scale'} icon/>
        </section>}
      </div>
      <WeightProgressCard store={store} period={weightPeriod} onPeriod={handleWeightPeriod} progress={weightProgress} onLogWeight={onLogWeight}/>
      <EnergyProgressCard store={store} period={energyPeriod} onPeriod={handleEnergyPeriod} progress={energyProgress}/>
      </section>
      <section className="dashboard-section dashboard-section-body" aria-labelledby="dashboard-body-title">
        <h2 id="dashboard-body-title" className="dashboard-section-title sr-only">Body</h2>
        <BodyHub store={store} onOpenPage={onOpenBody}/>
      </section>
      <section className="dashboard-section dashboard-section-activity">
        <ActivityCard store={store} onSettings={onSettings}/>
        <WeightHistoryCard store={store} progress={weightProgress} onLogWeight={onLogWeight}/>
      </section>
      </div>
    </>}
    {goalOpen&&goalDecision&&<Suspense fallback={null}><GoalReachedDialog open progress={goalProgress} store={store} onClose={()=>{setGoalOpen(false);goalRestore?.focus();}} onChooseGoal={onCoach}/></Suspense>}
    <CheckInDialog open={checkInOpen} store={store} restoreFocus={checkInRestore} onClose={()=>setCheckInOpen(false)}/>
  </>;
}
