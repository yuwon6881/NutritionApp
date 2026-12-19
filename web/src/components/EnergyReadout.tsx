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

/** Why a balance cannot be drawn, in plain words; unknown stays unknown instead of becoming zero. */
function balanceNote(row:ProgressEnergyBucket){
  if(row.balance!=null)return row.balance>0?'Surplus':row.balance<0?'Deficit':'Even';
  if(row.intake==null)return 'Nothing logged';
  if(row.maintenance==null)return 'No maintenance estimate';
  return row.days>1?'Some days unlogged':'Still logging';
}

/**
 * The selected day, week, or month in fixed cells, so a new selection never moves the chart.
 * The cells the visible chart draws are emphasised.
 */
export function EnergyReadout({id,row,grouping,energyUnit,view}:{id:string;row?:ProgressEnergyBucket;grouping:BucketGrouping;energyUnit:EnergyUnit;view:EnergyView}){
  const unit=energyLabel(energyUnit);
  const state=row?status(row):undefined;
  const figure=(value:number|null|undefined,signed=false)=>value==null?<span className="figure is-unknown">—</span>
    :<><span className="figure">{signed?signedEnergy(value,energyUnit):displayEnergy(value,energyUnit)}</span> <span className="unit">{unit}</span></>;
  const tone=row?.balance==null?'':row.balance>0?'is-surplus':row.balance<0?'is-deficit':'';
  return <div id={id} className="chart-readout energy-readout" aria-live="polite">
    <div className="energy-readout-head">
      <strong className="chart-readout-date">{row?bucketReadoutLabel(row.date,row.end,grouping):'—'}</strong>
      {state&&<span className={`energy-readout-status is-${state.tone}`}>{state.text}{row&&row.days>1&&row.complete?' · '+row.loggedDays+'/'+row.days+' logged':''}</span>}
    </div>
    <dl className="energy-readout-cells">
      <div className={view==='intake'?'is-active':''}>
        <dt><span className="legend-swatch swatch-intake" aria-hidden="true"/>Intake</dt>
        <dd>{figure(row?.intake)}</dd>
      </div>
      <div className={view==='intake'?'is-active':''}>
        <dt><span className="legend-line swatch-maintenance" aria-hidden="true"/>Maintenance</dt>
        <dd>{figure(row?.maintenance)}</dd>
      </div>
      <div className={`${view==='balance'?'is-active ':''}${tone}`.trim()}>
        <dt><span className={`legend-swatch ${row?.balance!=null&&row.balance<0?'swatch-deficit':row?.balance!=null&&row.balance>0?'swatch-surplus':'swatch-missing'}`} aria-hidden="true"/>Balance</dt>
        <dd>{figure(row?.balance,true)}</dd>
        <small>{row&&row.days>1?row.balanceDays+'/'+row.days+' days':row?balanceNote(row):'—'}</small>
      </div>
    </dl>
  </div>;
}
