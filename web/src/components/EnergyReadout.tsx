import type {EnergyUnit,ProgressEnergyBucket} from '../types';
import {displayEnergy,energyLabel,signedEnergy} from '../lib/units';
import type {BucketGrouping} from '../lib/chartLabels';
import {bucketReadoutLabel} from '../lib/chartLabels';

export type EnergyView='intake'|'balance';

function status(row:ProgressEnergyBucket){
  if(row.intake==null)return {tone:'none',text:'Not logged'};
  if(row.complete)return {tone:'complete',text:'Fully logged'};
  return row.days>1
    ?{tone:'none',text:`${row.loggedDays}/${row.days} days logged`}
    :{tone:'open',text:'Still logging'};
}

/** The day's logging, said only where the Balance cell under it does not already say the same. */
const showsStatus=(row:ProgressEnergyBucket)=>row.days>1||row.complete;

/** Why a day has no balance, in plain words; unknown stays unknown instead of becoming zero. */
function balanceNote(row:ProgressEnergyBucket){
  if(row.intake==null)return 'Not logged';
  return row.complete?'No estimate':'Still logging';
}

/**
 * The selected day, week, or month in fixed cells, so a new selection never moves the chart.
 */
export function EnergyReadout({id,row,grouping,energyUnit}:{id:string;row?:ProgressEnergyBucket;grouping:BucketGrouping;energyUnit:EnergyUnit}){
  const unit=energyLabel(energyUnit);
  const state=row?status(row):undefined;
  const span=row!=null&&row.days>1;
  const figure=(value:number|null|undefined,signed=false,word='')=>value==null?<span className="figure is-unknown">—</span>
    :<><span className="figure">{signed?signedEnergy(value,energyUnit):displayEnergy(value,energyUnit)}</span> <span className="unit">{unit}{word}</span></>;
  const tone=row?.balance==null?'':row.balance>0?'is-surplus':row.balance<0?'is-deficit':'';
  return <div id={id} className="chart-readout energy-readout" aria-live="polite">
    <div className={grouping==='daily'?'energy-readout-head':'energy-readout-head is-span'}>
      <strong className="chart-readout-date">{row?bucketReadoutLabel(row.date,row.end,grouping):'—'}</strong>
      {row&&state&&showsStatus(row)&&<span className={`energy-readout-status is-${state.tone}`}>{state.text}</span>}
    </div>
    <dl className={`energy-readout-cells is-energy${span?' has-notes':''}`}>
      <div>
        <dt><span className="legend-swatch swatch-intake" aria-hidden="true"/>Intake</dt>
        <dd>{figure(row?.intake)}</dd>
      </div>
      <div>
        <dt><span className="legend-line swatch-maintenance" aria-hidden="true"/>Maintenance</dt>
        <dd>{figure(row?.maintenance)}</dd>
      </div>
      <div className={tone||undefined}>
        <dt><span className={`legend-swatch ${row?.balance!=null&&row.balance<0?'swatch-deficit':row?.balance!=null&&row.balance>0?'swatch-surplus':'swatch-missing'}`} aria-hidden="true"/>Balance</dt>
        <dd>{figure(row?.balance,true,row?.balance?row.balance>0?' surplus':' deficit':'')}</dd>
        {row&&(span?<small>{row.balanceDays}/{row.days} days</small>:row.balance==null&&<small>{balanceNote(row)}</small>)}
      </div>
    </dl>
  </div>;
}
