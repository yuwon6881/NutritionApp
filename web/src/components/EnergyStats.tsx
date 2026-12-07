import type {ReactNode} from 'react';
import type {EnergyUnit,ProgressEnergyStatistics} from '../types';
import {displayEnergy,energyLabel,signedEnergy} from '../lib/units';

function Stat({label,value,note,tone}:{label:string;value:ReactNode;note?:ReactNode;tone?:string}){
  return <div className={tone}>
    <dt>{label}</dt>
    <dd>{value}</dd>
    {note&&<small>{note}</small>}
  </div>;
}

/** Period totals for the Energy tab: tiles side by side, a label-and-value list on phones. */
export function EnergyStats({stats,energyUnit}:{stats?:ProgressEnergyStatistics;energyUnit:EnergyUnit}){
  const unit=<span className="unit">{energyLabel(energyUnit)}</span>;
  const balance=stats?.totalBalance;
  const tone=balance==null||balance===0?undefined:balance>0?'is-surplus':'is-deficit';
  const days=stats?.days??0;
  return <dl className="energy-stats">
    <Stat label="Complete days" value={<>{stats?.completeDays??0} <span className="unit">of {days}</span></>} />
    <Stat label="Average intake" value={<>{displayEnergy(stats?.averageIntake,energyUnit)} {unit}</>}/>
    <Stat label="Recorded balance" tone={tone} value={<>{signedEnergy(balance,energyUnit)} {unit}</>} note={stats?.balanceDays!=null&&`${stats.balanceDays}/${days} days`}/>
  </dl>;
}
