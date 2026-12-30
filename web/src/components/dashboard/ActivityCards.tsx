import {useEffect,useRef} from 'react';
import type {NutritionStore} from '../../useNutritionStore';
import {today} from '../../lib/format';
import {useGoogleHealth} from '../../lib/googleHealth';
import {takeTarget} from '../../lib/pageTarget';
import {Button} from '../ui/Button';
import {CardFeedback} from '../ui/CardFeedback';
import {EmptyState} from '../ui/EmptyState';
import {SyncedAt} from '../ui/SyncedAt';
import {useArrived} from '../ui/useArrived';
import {GoogleHealthProgressChart} from '../GoogleHealthProgressChart';
import {StepCalorieCalculator} from '../StepCalorieCalculator';
import {TrainingSummaryCard} from '../TrainingSummaryCard';

/** Daily steps from Google Health, when they last came in, and what they are worth in calories. */
function StepsCard({store,health,loading,failed,onRetry,onSettings}:{store:NutritionStore;health:ReturnType<typeof useGoogleHealth>['state'];loading:boolean;failed:boolean;onRetry:()=>void;onSettings?:()=>void}){
  const arrived=useArrived(loading&&!health.days?.length);
  const timeZone=store.state!.profile?.timeZone;
  const openSettings=onSettings&&{label:'Open Settings',onClick:onSettings};
  const connected=health.status==='connected';
  return <section className="panel dashboard-wide-card steps-card" data-arrived={arrived} aria-labelledby="steps-card-title">
    <div className="dashboard-card-head">
      <h2 id="steps-card-title" className="dashboard-card-title">Steps</h2>
      {connected&&<SyncedAt at={health.lastSyncedAt} timeZone={timeZone} stale={health.freshness==='stale'}/>}
    </div>
    {health.status==='reconnect_required'&&<CardFeedback tone="warning" title="Google Health needs reconnecting"
      message="Authorization has expired or was revoked, so new step totals are unavailable." action={openSettings}/>}
    {connected&&health.warningMessage&&<CardFeedback tone="warning" title="Step sync needs attention" message={health.warningMessage} action={openSettings}/>}
    {failed?<CardFeedback title="Steps could not load" message="Check your connection, then try again." action={{label:loading?'Trying…':'Try again',onClick:onRetry,disabled:loading}}/>
      :<GoogleHealthProgressChart days={health.days??[]} status={health.status} freshness={health.freshness} todayDate={today(timeZone)} loading={loading} onOpenSettings={onSettings}/>}
    <StepCalorieCalculator store={store}/>
  </section>;
}

/**
 * Activity that did not come from the food diary: steps from Google Health and workouts from the Workout
 * app, each on a card of its own so neither hides behind the other. A connected one comes before one that
 * is not; without either, one card says how to connect them.
 */
export function ActivityCards({store,onSettings}:{store:NutritionStore;onSettings?:()=>void}){
  const {state:health,loading:healthLoading,failed,refresh}=useGoogleHealth();
  const state=store.state!;
  const loadTrainingSummaries=store.loadTrainingSummaries;
  useEffect(()=>{if(state.workoutConnected!==false)void loadTrainingSummaries?.();},[loadTrainingSummaries,state.workoutConnected]);
  const hasWorkouts=Boolean(state.trainingSummaries?.length);
  const healthConnected=health.status!=='disconnected';
  const workoutConnected=Boolean(state.workoutConnected||hasWorkouts);
  const workoutSettled=Boolean(store.trainingResolved||state.trainingSyncedAt||hasWorkouts);
  const loading=healthLoading||(!workoutSettled&&state.workoutConnected!==false);
  // The Dashboard's Workouts tile lands on its own card, which is under the steps on a phone.
  const workoutsRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(takeTarget()==='workouts')workoutsRef.current?.scrollIntoView({block:'start',behavior:'instant'});},[]);
  if(!healthConnected&&!workoutConnected&&!loading&&!failed)return <div className="activity-cards"><section className="panel dashboard-wide-card activity-cards-empty">
    <EmptyState title="No activity connected"
      description="Steps come from Google Health and workouts from Workout. Neither changes your targets."
      action={onSettings&&<Button variant="secondary" onClick={onSettings}>Open connected apps</Button>}/>
  </section></div>;
  const steps=<StepsCard key="steps" store={store} health={health} loading={healthLoading} failed={failed} onRetry={()=>void refresh(true)} onSettings={onSettings}/>;
  const workouts=<div key="workouts" ref={workoutsRef} className="activity-workouts">
    <TrainingSummaryCard syncedAt={state.trainingSyncedAt} summaries={state.trainingSummaries} settings={state.settings} timeZone={state.profile?.timeZone} workoutConnected={state.workoutConnected} warning={state.workoutWarning} loading={store.trainingLoading} resolved={store.trainingResolved} error={store.trainingError} onOpenSettings={onSettings} onRetry={()=>void loadTrainingSummaries?.(true)}/>
  </div>;
  return <div className="activity-cards">{healthConnected||healthLoading||failed||!workoutConnected?[steps,workouts]:[workouts,steps]}</div>;
}
