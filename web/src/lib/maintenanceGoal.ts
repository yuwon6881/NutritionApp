import type {CoachResult,Plan,ProfileDraft} from '../types';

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
