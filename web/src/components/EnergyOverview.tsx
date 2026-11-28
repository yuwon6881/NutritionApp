import type {EnergyUnit,TodayNutritionView} from '../types';
import {displayEnergy,energyLabel} from '../lib/units';
import {EnergyRing} from './EnergyRing';

/**
 * The Dashboard's calories in one row: in Remaining view, logged sits on the left and the ring
 * centres what is left (or over); in Current view, left (or over) sits on the left and the ring
 * centres what is logged. The target always sits on the right; each figure appears once and an
 * unknown target stays unknown rather than reading as zero.
 */
export function EnergyOverview({total,target,energyUnit,intro,view='remaining'}:{total:number;target:number|null|undefined;energyUnit:EnergyUnit;intro:boolean;view?:TodayNutritionView}){
  const unit=energyLabel(energyUnit);
  const hasTarget=target!=null&&target>0;
  const difference=hasTarget?target-total:null;
  const over=difference!=null&&difference<0&&displayEnergy(-difference,energyUnit)!=='0';
  return <div className="energy-overview">
    {view==='remaining'
      ?<p className="energy-side energy-logged">
        {!hasTarget
          ?<><strong>—</strong><span>Set up your coach</span></>
          :<><strong>{displayEnergy(total,energyUnit)}</strong><span>{unit} logged</span></>}
      </p>
      :<p className="energy-side energy-left">
        {difference==null
          ?<><strong>—</strong><span>Set up your coach</span></>
          :!over
            ?<><strong>{displayEnergy(Math.max(0,difference),energyUnit)}</strong><span>{unit} left</span></>
            :<><strong className="energy-over">{displayEnergy(-difference,energyUnit)}</strong><span>{unit} over</span></>}
      </p>}
    <EnergyRing total={total} target={target} energyUnit={energyUnit} intro={intro} view={view}/>
    <p className="energy-side energy-target">
      <strong>{hasTarget?displayEnergy(target,energyUnit):'—'}</strong><span>{unit} target</span>
    </p>
  </div>;
}
