import type {CoachResult,Plan,Profile,ProfileDraft,UnitPreferences} from '../types';
import {displayWeight,weightLabel} from './units';

export const maintenanceBandKg=1.5/2.2046226218;

export function activeMaintenanceTarget(plans:readonly Plan[]):number|null{
  const active=plans.find(plan=>!plan.deleted);
  if(!active)return null;
  try{
    const result:CoachResult=JSON.parse(active.resultJson);
    const target=result.goalProgress?.targetWeight;
    return result.effectiveGoal==='maintain'&&result.goalProgress?.goal==='maintain'&&target!=null&&Number.isFinite(target)?target:null;
  }catch{
    return null;
  }
}

export function recentMaintenanceTrend(points:readonly {date:string;kg:number}[],today:string):number|null{
  const current=Date.parse(today);
  const daysAgo=(date:string)=>(current-Date.parse(date))/86400000;
  const recent=points.filter(point=>daysAgo(point.date)>=0&&daysAgo(point.date)<=14);
  const first=recent[0];
  const last=recent.at(-1);
  return recent.length>=3&&first&&last&&daysAgo(last.date)<=7&&daysAgo(first.date)-daysAgo(last.date)>=2
    ?last.kg:null;
}

export function maintenanceRate(profile:ProfileDraft,trendKg:number|null):number{
  const target=profile.targetWeightKg;
  if(target==null||target<20||target>400||trendKg==null)return 0;
  if(trendKg<target-maintenanceBandKg)return 0.15;
  return trendKg>target+maintenanceBandKg&&target/Math.pow(profile.heightCm/100,2)>=18.5?-0.15:0;
}

export type MaintenanceStanding={
  lowKg:number;
  highKg:number;
  state:'in'|'above'|'below'|'unknown';
  /** Past the nearest edge of the range; zero inside it. */
  offKg:number;
  /** Where the trend sits on a scale twice as wide as the range, from 0 to 1. */
  position:number|null;
};

/** Where the trend weight stands against the range Coach keeps it in. */
export function maintenanceStanding(targetKg:number,trendKg:number|null|undefined):MaintenanceStanding{
  const lowKg=targetKg-maintenanceBandKg,highKg=targetKg+maintenanceBandKg;
  if(trendKg==null)return {lowKg,highKg,state:'unknown',offKg:0,position:null};
  const state=trendKg>highKg?'above':trendKg<lowKg?'below':'in';
  return {
    lowKg,highKg,state,
    offKg:state==='above'?trendKg-highKg:state==='below'?lowKg-trendKg:0,
    position:Math.min(Math.max((trendKg-targetKg)/(4*maintenanceBandKg)+0.5,0),1),
  };
}

export function standingLabel(standing:MaintenanceStanding,units:UnitPreferences):string{
  if(standing.state==='unknown')return 'No weigh-ins yet';
  if(standing.state==='in')return 'In range';
  const off=displayWeight(standing.offKg,units.weight,1);
  return Number(off)===0?`Just ${standing.state} range`:`${off} ${weightLabel(units.weight)} ${standing.state} range`;
}

/** What Coach does about a trend outside the range, or null when it does nothing. */
export function correctionNote(profile:Profile,trendKg:number|null,accepted:CoachResult|undefined):string|null{
  const rate=maintenanceRate(profile,trendKg);
  if(rate===0)return null;
  const change=rate<0?'a little less':'a little more';
  return accepted?.effectiveGoal==='maintain'&&Math.sign(accepted.goalRatePercent??0)===Math.sign(rate)
    ?`Your target already asks for ${change} than maintenance until your trend is back in range.`
    :`Your next check-in will ask for ${change} than maintenance until your trend is back in range.`;
}
