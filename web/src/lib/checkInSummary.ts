import type {EnergyEvidence,EnergyUnit,HeldChange,TargetLimit} from '../types';
import {holdKind,type HoldKind} from './estimateHold';
import {displayEnergy,energyLabel} from './units';

export type CheckInFigureKind='maintenance'|'logged'|'unlogged'|'weighIns';
export interface CheckInFigure {kind:CheckInFigureKind;label:string;value:string;note?:string}

/** The most a target moves at one check-in; mirrors Coach.WeeklyStepKcal. */
const WEEKLY_STEP_KCAL=100;

/** Why the target moved or stayed: at most one short line, empty when the figures say it, and what explains it for whoever opens the details. */
export interface CheckInReason {text:string;detail?:string}

/** What to do about an estimate the server held, by cause. */
const heldReasons:Record<HoldKind,CheckInReason>={
  logging:{text:'Coach needs more logged days.'},
  weighIns:{text:'Coach needs more weigh-ins.'},
  intakeChange:{text:'Your weight is still settling.',detail:'You recently changed how much you eat.'},
  weightShift:{text:'Your weight is still settling.',detail:'It shifted suddenly, so Coach waits before counting it.'},
  unlogged:{text:'Unlogged days make this unclear.',detail:'Your weight moved differently on days without food. Log them to update your target.'},
  review:{text:'Your logs and weigh-ins don’t match.',detail:'Check both for mistakes.'},
  other:{text:'Not enough recent data yet.'}
};

/**
 * Plain words for why the target moved or stayed. A held estimate names what is missing: it is unknown whether
 * needs moved, so it never reads as "barely moved". `correction` is the pace a maintenance plan uses to come back
 * into its range, zero inside it.
 */
export function checkInReason({holdReason,changed,adaptive=true,reason,limit,held,correction=0,energyUnit='kcal'}:{
  holdReason?:string|null;changed:boolean;adaptive?:boolean;reason?:string|null;limit?:TargetLimit|null;held?:HeldChange|null;correction?:number|null;energyUnit?:EnergyUnit;
}):CheckInReason{
  const hold=holdReason?.trim();
  if(hold)return {text:hold};
  const energy=(kcal:number)=>`${displayEnergy(kcal,energyUnit)} ${energyLabel(energyUnit)}`;
  if(limit==='minimum')return {text:'This is the lowest target Coach sets.',detail:'Your weight may change more slowly than planned.'};
  if(!adaptive)return changed
    ?{text:'Set from your goal.',detail:'Coach adjusts it as you log food and weigh in.'}
    :heldReasons[holdKind(reason??'')??'other'];
  const step=limit==='weekly_step'?`Targets move at most ${energy(WEEKLY_STEP_KCAL)} a week, so more may follow.`:undefined;
  if(correction)return {text:`A small ${correction<0?'deficit':'surplus'} until you’re back in range.`,detail:step};
  // The figure and its change already say it.
  if(changed)return {text:'',detail:step};
  if(!held)return {text:'Your needs barely moved.'};
  // The change that was left out, with its size, so a week that holds still shows the estimate at work.
  return held.kcal===0||displayEnergy(Math.abs(held.kcal),energyUnit)==='0'
    ?{text:'It already matches your needs.'}
    :{text:`Only ${energy(Math.abs(held.kcal))} ${held.kcal<0?'lower':'higher'} this week.`,detail:`Coach makes changes of ${energy(held.threshold)} or more.`};
}

/** What the person burns as Coach now estimates it, and how far that moved since the accepted plan. */
export type MaintenanceMove={previous:number|null|undefined;current:number|null|undefined};

function maintenanceFigure({previous,current}:MaintenanceMove,energyUnit:EnergyUnit):CheckInFigure[]{
  if(current==null)return [];
  const unit=energyLabel(energyUnit);
  const moved=previous==null?null:current-previous;
  const size=moved==null?'0':displayEnergy(Math.abs(moved),energyUnit);
  return [{kind:'maintenance',label:'Maintenance estimate',value:`${displayEnergy(current,energyUnit)} ${unit}`,
    ...(moved==null?{}:{note:size==='0'?'No change since last plan':`${moved>0?'Up':'Down'} ${size} ${unit} since last plan`})}];
}

/**
 * Evidence behind the estimate as plain rows. Missing evidence yields no row rather than a zero.
 * The unlogged-day intake is stored in kcal and shown in the account's energy unit.
 */
export function checkInFigures(evidence:EnergyEvidence|null|undefined,energyUnit:EnergyUnit,maintenance?:MaintenanceMove):CheckInFigure[]{
  if(!evidence)return [];
  const figures:CheckInFigure[]=[...(maintenance?maintenanceFigure(maintenance,energyUnit):[]),{kind:'logged',label:'Days logged',value:`${evidence.loggedDays} of ${evidence.windowDays}`}];
  const unlogged=evidence.unloggedDays??0;
  if(unlogged>0){
    const mean=evidence.unloggedMeanIntake;
    const note=mean==null?undefined:`Counted at about ${displayEnergy(Math.round(mean/10)*10,energyUnit)} ${energyLabel(energyUnit)} a day`;
    figures.push({kind:'unlogged',label:'Unlogged days',value:`${unlogged}`,note});
  }
  figures.push({kind:'weighIns',label:'Weigh-ins',value:`${evidence.weighIns}`,note:`Across ${evidence.weighInSpanDays} days`});
  return figures;
}

export interface CheckInAdjustment {kind:'ignored'|'counted';lead:string;detail:string}

const weighIns=(count:number)=>`${count} weigh-in${count===1?'':'s'}`;

/**
 * What marked weigh-ins did to the estimate, in outcome-first sentences. Weigh-ins merely counted at reduced weight
 * while water settles are a calculation detail the user cannot act on, so they are not listed.
 */
export function checkInAdjustments(evidence:EnergyEvidence|null|undefined):CheckInAdjustment[]{
  const ignored=evidence?.contextExcluded??0;
  const counted=evidence?.contextReinstated??0;
  const lines:CheckInAdjustment[]=[];
  if(ignored>0)lines.push({kind:'ignored',lead:`${weighIns(ignored)} ignored.`,detail:`You marked ${ignored===1?'it':'them'} as temporary.`});
  if(counted>0)lines.push({kind:'counted',lead:`${weighIns(counted)} counted after all.`,detail:'Your weight stayed at that level.'});
  return lines;
}
