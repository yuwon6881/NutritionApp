import {ChevronRight} from 'lucide-react';
import {Button} from '../ui/Button';
import {FactLine} from '../ui/FactLine';

export interface PlanRow<T extends string>{step:T;label:string;value?:string}

/** The parts of a plan, each beside what it is set to. A line opens its step. */
export function PlanRows<T extends string>({rows,current,disabled,name,onPick}:{
  rows:readonly PlanRow<T>[];
  /** The step in view, when the rows are a way around the plan. */
  current?:T;
  disabled?:boolean;
  /** What a row's button is called. */
  name:(row:PlanRow<T>)=>string;
  onPick:(step:T)=>void;
}){
  return <dl className="plan-rows">
    {rows.map(row=><div key={row.step} className="plan-row">
      <dt>{row.label}</dt>
      <dd>
        {row.value&&<span className="plan-row-value"><FactLine text={row.value}/></span>}
        <Button presentation="plain" className="plan-row-edit" disabled={disabled} aria-label={name(row)} aria-current={row.step===current?'step':undefined} onClick={()=>onPick(row.step)}/>
        <ChevronRight size={18} className="plan-row-chevron" aria-hidden="true"/>
      </dd>
    </div>)}
  </dl>;
}
