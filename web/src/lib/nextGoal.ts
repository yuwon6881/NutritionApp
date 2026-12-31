import type {AppState,ProfileDraft} from '../types';
import {calculateLivePace,profileAge} from './coachCalc';
import {currentGoal} from './currentGoal';
import {goalResult,sparkline} from './dashboardGlance';
import {goalOutcome} from './goalDecision';
import {resolveMaintenanceWeight} from './goalPhase';
import {goalWeighIns,goalWeight} from './goalProgress';
import {shiftIsoDate} from './loggingCalendar';
import {recentMaintenanceTrend} from './maintenanceGoal';
import {equationProfile} from './profileExpenditure';
import {displayWeight,unitsFor,weightLabel} from './units';
import {cleanTrend,type SignalPoint} from './weightSignal';

export type GoalKey='lose'|'maintain'|'gain';
export const goalKeys:readonly GoalKey[]=['lose','maintain','gain'];

/** The draft once a goal is picked: its usual pace, starting today from the weight the account goes by. */
export function withGoal(draft:ProfileDraft,goal:ProfileDraft['goal'],{current,weightKg}:{current:string;weightKg:number}):ProfileDraft{
  return {...draft,goal,
    goalRatePercent:goal==='lose'?-.5:goal==='gain'?.25:0,
    energyAdjustmentPercent:goal==='lose'?15:goal==='gain'?5:0,
    phaseMode:goal==='maintain'?'duration':'weight',
    phaseStart:current,
    phaseStartWeightKg:weightKg,
    targetWeightKg:goal==='maintain'?null:weightKg,
    durationWeeks:draft.durationWeeks??8};
}

/** What a draft comes to each day, worked out from the diary's weigh-ins and the maintenance learned so far. */
export function draftEstimate(draft:ProfileDraft,{weights,current,weightKg,expenditure}:{weights:readonly SignalPoint[];current:string;weightKg:number;expenditure:number|null}){
  const holds=draft.goal==='maintain';
  const maintenanceWeight=draft.targetWeightKg??resolveMaintenanceWeight(weights,current,weightKg);
  const profile=equationProfile(holds?{...draft,targetWeightKg:maintenanceWeight}:draft,weights,current);
  const maintenanceTrend=holds?recentMaintenanceTrend(cleanTrend(weights,current),current):null;
  return {profile,maintenanceWeight,maintenanceTrend,live:calculateLivePace(profile,undefined,expenditure,current,maintenanceTrend)};
}

/** The daily calories each goal would start at: the draft's own as it is set, the others at their usual pace. Unknown where Coach would not set that target. */
export function goalCalories(draft:ProfileDraft,basis:Parameters<typeof draftEstimate>[1]):Record<GoalKey,number|null>{
  const covered=profileAge(draft,basis.current)>=18&&!draft.pregnancyOrBreastfeeding&&!draft.medicalNutrition;
  const of=(goal:GoalKey)=>{
    const {profile,live}=draftEstimate(draft.goal===goal?draft:withGoal(draft,goal,basis),basis);
    const underweight=goal==='lose'&&profile.weightKg/(profile.heightCm/100)**2<18.5;
    return covered&&!underweight&&live.expenditure>0?live.target:null;
  };
  return {lose:of('lose'),maintain:of('maintain'),gain:of('gain')};
}

export type FinishedGoal={
  title:string;
  /** What changed since the start, signed; absent when either weight is unknown. */
  change:string|null;
  /** How long it took, and what that came to a week. */
  facts:readonly string[];
  /** The trend from the first day to now, and the weights at both ends. */
  line:readonly {x:number;y:number}[];
  ends:readonly [string,string]|null;
};

/** A phase shorter than this says little about a weekly pace. */
const PACE_DAYS=14;
/** The line starts where the goal did, give or take the days before a first weigh-in. */
const START_SLACK_DAYS=7;

/** What came of the goal that is over, in the same figures the Dashboard's Goal card gives. Null while it runs. */
export function finishedGoal(state:AppState,current:string):FinishedGoal|null{
  const {progress,metric,decision}=currentGoal(state,current);
  const title=goalOutcome(progress,metric);
  if(!title||!progress||!state.profile)return null;
  const units=unitsFor(state.settings);
  const unit=weightLabel(units.weight);
  const kg=(value:number)=>`${displayWeight(value,units.weight,1)} ${unit}`;
  const {phaseStart}=state.profile;
  const {changeKg,change,until,length}=goalResult(progress,units,{current,phaseStart,endedOn:decision?.date,metric});
  const days=phaseStart?(Date.parse(until)-Date.parse(phaseStart))/86400000:0;
  // Holding a weight has no pace to look back on.
  const pace=changeKg!=null&&days>=PACE_DAYS&&progress.goal!=='maintain'?displayWeight(Math.abs(changeKg)/days*7,units.weight,1):'';
  const start=progress.startWeight,now=goalWeight(progress,metric);
  const {trend}=goalWeighIns([...(state.weightTrendSeed??[]),...state.weights.filter(weight=>!weight.deleted)],current);
  const since=phaseStart?trend.filter(point=>point.date>=phaseStart):[];
  const whole=phaseStart!=null&&since.length>0&&since[0].date<=shiftIsoDate(phaseStart,START_SLACK_DAYS);
  return {title,change,
    facts:[...(length?[length]:[]),...(Number(pace)>0?[`${pace} ${unit} a week`]:[])],
    line:whole?sparkline(since.map(point=>({date:point.date,value:point.kg})),1):[],
    ends:start!=null&&now!=null?[kg(start),kg(now)]:null};
}
