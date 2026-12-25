import type {EnergyEvidence,EnergyUnit,TargetLimit} from '../types';
import {holdKind,type HoldKind} from './estimateHold';
import {displayEnergy,energyLabel} from './units';

export type CheckInFigureKind='logged'|'unlogged'|'weighIns';
export interface CheckInFigure {kind:CheckInFigureKind;label:string;value:string;note?:string}

/** The most a target moves at one check-in; mirrors Coach.WeeklyStepKcal. */
const WEEKLY_STEP_KCAL=100;

/** What to do about an estimate the server held, by cause. */
const heldHeadlines:Record<HoldKind,string>={
  logging:'Your target stays the same. Coach needs more logged days before it can update it.',
  weighIns:'Your target stays the same. Coach needs more weigh-ins before it can update it.',
  intakeChange:'Your target stays the same while your weight settles after a change in how much you eat.',
  weightShift:'Your target stays the same until a recent shift in your weight settles.',
  unlogged:'Your target stays the same. Your weight moved differently on unlogged days, so log those days to update it.',
  review:'Your target stays the same. Your food logs and weigh-ins do not add up, so check them for mistakes.',
  other:'Your target stays the same. There is not enough recent data to update it.'
};

/**
 * Plain words for why the target moved or stayed. A held estimate names what is missing: it is unknown whether
 * needs moved, so it never reads as "barely moved".
 */
export function checkInHeadline({holdReason,changed,adaptive=true,reason,limit,energyUnit='kcal'}:{
  holdReason?:string|null;changed:boolean;adaptive?:boolean;reason?:string|null;limit?:TargetLimit|null;energyUnit?:EnergyUnit;
}):string{
  const hold=holdReason?.trim();
  if(hold)return hold;
  if(limit==='minimum')return 'This is the lowest target Coach sets, so your weight may change more slowly than you planned.';
  if(!adaptive)return changed
    ?'Set from your goal and current estimate. Coach will adjust it as you log food and weigh in.'
    :heldHeadlines[holdKind(reason??'')??'other'];
  if(!changed)return 'Your estimated needs barely moved, so your target stays the same.';
  const updated='Updated from your recent food logs and weigh-ins.';
  return limit==='weekly_step'
    ?`${updated} Targets move at most ${displayEnergy(WEEKLY_STEP_KCAL,energyUnit)} ${energyLabel(energyUnit)} a week, so more may follow.`
    :updated;
}

/**
 * Evidence behind the estimate as plain rows. Missing evidence yields no row rather than a zero.
 * The unlogged-day intake is stored in kcal and shown in the account's energy unit.
 */
export function checkInFigures(evidence:EnergyEvidence|null|undefined,energyUnit:EnergyUnit):CheckInFigure[]{
  if(!evidence)return [];
  const figures:CheckInFigure[]=[{kind:'logged',label:'Days logged',value:`${evidence.loggedDays} of ${evidence.windowDays}`}];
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
  if(ignored>0)lines.push({kind:'ignored',lead:`${weighIns(ignored)} ignored.`,detail:`You marked ${ignored===1?'it':'them'} as temporary, so ${ignored===1?'it':'they'} didn't affect your calories.`});
  if(counted>0)lines.push({kind:'counted',lead:`${weighIns(counted)} counted after all.`,detail:`Your weight stayed at that level, so ${counted===1?'it was':'the change was'} real.`});
  return lines;
}
