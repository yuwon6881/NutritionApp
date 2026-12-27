import {useId,useState} from 'react';
import {CalendarCheck,CalendarX2,ChevronDown,Flame,RotateCw,Scale,type LucideIcon} from 'lucide-react';
import type {EnergyEvidence,EnergyUnit} from '../types';
import {Button} from './ui/Button';
import {checkInAdjustments,checkInFigures,type CheckInFigureKind,type MaintenanceMove} from '../lib/checkInSummary';

const FIGURE_ICONS:Record<CheckInFigureKind,LucideIcon>={maintenance:Flame,logged:CalendarCheck,unlogged:CalendarX2,weighIns:Scale};

/** Evidence behind a check-in, collapsed so the headline figure stays the focus. */
export function CheckInDetails({evidence,maintenance,explanation,energyUnit}:{evidence:EnergyEvidence|null|undefined;maintenance?:MaintenanceMove;explanation?:string;energyUnit:EnergyUnit}){
  const [open,setOpen]=useState(false);
  const bodyId=useId();
  const figures=checkInFigures(evidence,energyUnit,maintenance);
  const adjustments=checkInAdjustments(evidence);
  // The long explanation is only the fallback when there is no evidence to show as figures.
  const fallback=figures.length?undefined:explanation;
  if(!figures.length&&!fallback)return null;
  return <div className="check-in-details" data-open={open||undefined}>
    <Button presentation="plain" className="check-in-details-toggle" aria-expanded={open} aria-controls={bodyId} onClick={()=>setOpen(value=>!value)}>
      <span>How this was worked out</span>
      <ChevronDown size={16} className="disclosure-chevron" aria-hidden="true"/>
    </Button>
    {open&&<div id={bodyId} className="check-in-details-body">
      {figures.length>0&&<dl className="check-in-figures">
        {figures.map(figure=>{
          const Icon=FIGURE_ICONS[figure.kind];
          return <div key={figure.kind}>
            <span className="coach-icon-tile" aria-hidden="true"><Icon size={16}/></span>
            <dt>{figure.label}{figure.note&&<small>{figure.note}</small>}</dt>
            <dd>{figure.value}</dd>
          </div>;
        })}
      </dl>}
      {adjustments.length>0&&<ul className="check-in-adjustments">
        {adjustments.map(item=>{
          const Icon=item.kind==='ignored'?Scale:RotateCw;
          return <li key={item.kind}><Icon size={15} aria-hidden="true"/><span><strong>{item.lead}</strong> {item.detail}</span></li>;
        })}
      </ul>}
      {fallback&&<p className="check-in-explanation">{fallback}</p>}
    </div>}
  </div>;
}
