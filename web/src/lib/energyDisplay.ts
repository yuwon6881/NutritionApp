import type {ProgressEnergyBucket} from '../types';

/** Each metric has its own denominator. Never count missing days as zero. */
export function energyDisplay(row:ProgressEnergyBucket,average:boolean):ProgressEnergyBucket{
  const balance=row.recordedBalance??row.balance;
  const balanceDays=row.balanceDays??(row.balance==null?0:row.days);
  const value=(total:number|null,count:number)=>average?(total!=null&&count>0?total/count:null):total;
  return {...row,balanceDays,intake:value(row.intake,row.loggedDays),
    maintenance:value(row.maintenance,row.days),balance:value(balance,balanceDays)};
}
