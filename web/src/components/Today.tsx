import {lazy,Suspense,useEffect,useMemo,useState} from 'react';
import {Plus} from 'lucide-react';
import type {NutritionStore} from '../useNutritionStore';
import type {CoachResult} from '../types';
import {longDate,today} from '../lib/format';
import {liveGoalProgress,mergeGoalProgress} from '../lib/goalProgress';
import {planForDate,targetsForDate} from '../lib/dailyTargets';
import {GoalReachedBanner} from './GoalReachedBanner';
import {goalNeedsDecision} from '../lib/goalDecision';
const GoalReachedDialog=lazy(()=>import('./GoalReachedDialog').then(module=>({default:module.GoalReachedDialog})));
import {openCheckIn} from '../lib/checkIn';
import {CheckInDialog} from './CheckInDialog';
import {unitsFor} from '../lib/units';
import {Button} from './ui/Button';
import {DashboardSkeleton} from './ui/Skeleton';
import {useOnlineStatus} from './ui/useOnlineStatus';
import type {Detail} from './dashboard/DetailPage';
import {GlanceTiles} from './dashboard/GlanceTiles';
import {HistoryNotice} from './dashboard/HistoryNotice';
import {TodayNutritionCard} from './dashboard/TodayNutritionCard';
import {useSavedPeriod} from './dashboard/useSavedPeriod';
import {useWeightProgress} from './dashboard/useWeightProgress';
import {MissedDaysCard} from './dashboard/MissedDaysCard';
import './dashboard/dashboard.css';

// The landing cascade plays once per launch; returning to the Dashboard uses the page transition only.
let dashboardIntroPlayed=false;

/**
 * The first look of the day: what is left to eat, the goal, then one figure per measure with how it compares.
 * Charts, lists and calendars live on the page each tile opens.
 */
export function Today({store,onCoach,onOpen,onLogFood}:{store:NutritionStore;onCoach:()=>void;onOpen:(page:Detail|'body'|'coach')=>void;onLogFood?:(trigger?:HTMLElement|null)=>void}){
  const state=store.state!;
  const date=today(state.profile?.timeZone);
  const loaded=date>=state.start&&date<=state.end;
  const energyUnit=unitsFor(state.settings).energy;
  // The tile draws the period chosen on the Weight page.
  const [weightPeriod]=useSavedPeriod(store,'weightPeriod');
  const weightProgress=useWeightProgress(store,weightPeriod);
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
  // A due check-in takes the ring's place: the target may change, so remaining calories stay hidden.
  const checkIn=openCheckIn(state,date);
  // A reached goal waits for the user's decision; its ring replaces the calorie ring until then.
  const goalDecision=loaded&&goalNeedsDecision(goalProgress,state.settings?.weightGoalMetric??'scale');
  const [goalOpen,setGoalOpen]=useState(false);
  const [goalRestore,setGoalRestore]=useState<HTMLElement|null>(null);
  return <>
    <header className="page-heading dashboard-heading">
      <div>
        <h1 data-page-heading tabIndex={-1}>Dashboard</h1>
        <p className="dashboard-date" data-updating={store.checkingServer||undefined}><span>{longDate(date)}</span><span className="dashboard-updating" aria-hidden="true">Updating</span></p>
        <span className="sr-only" role="status">{store.checkingServer?'Updating your figures':''}</span>
      </div>
      {loaded&&onLogFood&&<Button variant="tertiary" size="sm" className="dashboard-inline-action dashboard-add-action" aria-label="Log food from Dashboard" onClick={event=>onLogFood(event.currentTarget)}><Plus size={16} aria-hidden="true"/><span>Add food</span></Button>}
    </header>
    <HistoryNotice store={store} history={weightProgress}/>
    <GoalReachedBanner progress={goalProgress} store={store} onChooseGoal={onCoach} action="Open coach"/>
    {!loaded?online
      // Online, today is simply still arriving (a cold start or a waking server): show its shape, not an offline notice.
      ?<DashboardSkeleton heading={false} label="Loading today…"/>
      :<section className="panel">
        <h2>Not stored on this device</h2>
        <p>Connect to load this date.</p>
      </section>:<>
      {state.profile&&<MissedDaysCard store={store} current={date} confirmed={store.serverAnswered}/>}
      <div className={intro?'dashboard-cards dashboard-home dashboard-intro':'dashboard-cards dashboard-home'}>
        <section className="dashboard-today" aria-labelledby="dashboard-today-title">
          <h2 id="dashboard-today-title" className="sr-only">Today</h2>
          <TodayNutritionCard
            store={store}
            entries={entries}
            savedDay={savedDay}
            total={total}
            targets={targets}
            energyUnit={energyUnit}
            intro={intro}
            updating={store.checkingServer}
            goalDecision={goalDecision}
            checkIn={checkIn.schedule}
            checkInReady={checkIn.ready}
            onOpenCheckIn={trigger=>{setCheckInRestore(trigger);setCheckInOpen(true);}}
            onOpenGoal={trigger=>{setGoalRestore(trigger);setGoalOpen(true);}}
          />
        </section>
        <GlanceTiles store={store} current={date} energyUnit={energyUnit} checkInDue={checkIn.ready} weight={weightProgress} goal={goalProgress} onOpen={onOpen}/>
      </div>
    </>}
    {goalOpen&&goalDecision&&<Suspense fallback={null}><GoalReachedDialog open progress={goalProgress} store={store} onClose={()=>{setGoalOpen(false);goalRestore?.focus();}} onChooseGoal={onCoach}/></Suspense>}
    <CheckInDialog open={checkInOpen} store={store} restoreFocus={checkInRestore} onClose={()=>setCheckInOpen(false)}/>
  </>;
}
