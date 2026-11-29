import type {EnergyEvidence,EnergyUnit} from '../types';
import {displayEnergy,energyLabel} from './units';

export type CheckInFigureKind='logged'|'unlogged'|'weighIns';
export interface CheckInFigure {kind:CheckInFigureKind;label:string;value:string;note?:string}

/** One plain sentence for the check-in headline; the full server explanation stays available as detail. */
export function checkInHeadline({holdReason,changed}:{holdReason?:string|null;changed:boolean}):string{
  const hold=holdReason?.trim();
  if(hold)return hold;
  return changed
    ?'Updated from your recent food logs and weigh-ins.'
    :'Your estimated needs barely moved, so your target stays the same.';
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
