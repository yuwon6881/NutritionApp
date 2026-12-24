import type {EnergyUnit,ProgressEnergyStatistics} from '../types';
import {displayEnergy,energyLabel,signedEnergy} from '../lib/units';
import {ChartStats} from './ChartStats';

/** What the period adds up to: how much of it is logged, the average day, and the balance it left. */
export function EnergyStats({stats,energyUnit}:{stats?:ProgressEnergyStatistics;energyUnit:EnergyUnit}){
  const unit=energyLabel(energyUnit);
  const balance=stats?.totalBalance;
  const days=stats?.days??0;
  const completeDays=stats?.completeDays??0;
  const balanceDays=stats?.balanceDays;
  // Said only when the balance covers fewer days than the completed ones already counted beside it.
  const coverage=balance!=null&&balanceDays!=null&&balanceDays!==completeDays?`over ${balanceDays} of ${days} days`:undefined;
  return <ChartStats items={[
    {label:'Complete days',value:String(completeDays),unit:`of ${days}`},
    {label:'Average intake',value:displayEnergy(stats?.averageIntake,energyUnit),unit},
    {label:'Recorded balance',value:signedEnergy(balance,energyUnit),unit,note:coverage,
      tone:balance==null||balance===0?undefined:balance>0?'is-surplus':'is-deficit'},
  ]}/>;
}
