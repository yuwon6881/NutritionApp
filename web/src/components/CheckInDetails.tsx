import {useId,useState} from 'react';
import {ChevronDown} from 'lucide-react';
import type {EnergyEvidence,EnergyUnit} from '../types';
import {Button} from './ui/Button';
import {checkInAdjustments,checkInFigures,type MaintenanceMove} from '../lib/checkInSummary';

/** Evidence behind a check-in, collapsed so the headline figure stays the focus. */
export function CheckInDetails({evidence,maintenance,detail,explanation,energyUnit}:{evidence:EnergyEvidence|null|undefined;maintenance?:MaintenanceMove;detail?:string;explanation?:string;energyUnit:EnergyUnit}){
  const [open,setOpen]=useState(false);
  const bodyId=useId();
  const figures=checkInFigures(evidence,energyUnit,maintenance);
  const adjustments=checkInAdjustments(evidence);
  // The long explanation is only the fallback when there is no evidence to show as figures.
  const fallback=figures.length?undefined:explanation;
  if(!figures.length&&!fallback&&!detail)return null;
  return <div className="check-in-details" data-open={open||undefined}>
    <Button presentation="plain" className="check-in-details-toggle" aria-expanded={open} aria-controls={bodyId} onClick={()=>setOpen(value=>!value)}>
      <span>Details</span>
      <ChevronDown size={16} className="disclosure-chevron" aria-hidden="true"/>
    </Button>
    {open&&<div id={bodyId} className="check-in-details-body">
      {figures.length>0&&<dl className="check-in-figures">
        {figures.map(figure=><div key={figure.kind}>
          <dt>{figure.label}{figure.note&&<small>{figure.note}</small>}</dt>
          <dd>{figure.value}</dd>
        </div>)}
      </dl>}
      {adjustments.length>0&&<ul className="check-in-adjustments">
        {adjustments.map(item=><li key={item.kind}><strong>{item.lead}</strong> {item.detail}</li>)}
      </ul>}
      {(detail||fallback)&&<p className="check-in-explanation">{detail??fallback}</p>}
    </div>}
  </div>;
}
