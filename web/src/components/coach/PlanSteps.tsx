import {useRef,useState} from 'react';
import {ChevronDown} from 'lucide-react';
import {Button} from '../ui/Button';
import {Modal} from '../ui/Modal';
import {PlanRows,type PlanRow} from './PlanRows';
import './plan-steps.css';

interface StepsProps<T extends string>{steps:readonly PlanRow<T>[];index:number;onJump:(step:T)=>void}

/** How far along the plan is, by its title. It opens every step with what each is set to, and goes to the one pressed. */
export function PlanStepMenu<T extends string>({steps,index,onJump}:StepsProps<T>){
  const [open,setOpen]=useState(false);
  const picked=useRef<T|null>(null);
  const {step,label}=steps[index];
  return <>
    <Button variant="tertiary" size="md" className="plan-step-menu" aria-haspopup="dialog" aria-label={`Step ${index+1} of ${steps.length}, ${label}. Show all steps`} onClick={()=>setOpen(true)}>
      {index+1} of {steps.length}<ChevronDown size={16} aria-hidden="true"/>
    </Button>
    <Modal open={open} onClose={()=>setOpen(false)} title="Plan steps" width="sm" onCloseComplete={()=>{
      // Once the list is gone, so the step's heading, or an answer it still needs, can take the focus.
      const target=picked.current;
      picked.current=null;
      if(target&&target!==step)onJump(target);
    }}>
      <nav className="plan-step-list" aria-label="Jump to plan step">
        <PlanRows rows={steps} current={step} name={row=>row.value?`${row.label}: ${row.value}`:row.label} onPick={target=>{picked.current=target;setOpen(false);}}/>
      </nav>
    </Modal>
  </>;
}

/** One line for how far along the plan is. Where every step's name fits, the names stand under it and lead there. */
export function PlanProgress<T extends string>({steps,index,onJump}:Omit<StepsProps<T>,'onJump'>&{onJump?:(step:T)=>void}){
  return <>
    <div className="coach-step-progress" role="group" aria-label={`Plan progress: step ${index+1} of ${steps.length}, ${steps[index].label}`}>
      <div className="coach-step-progress-track" role="progressbar" aria-label="Plan completion" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={index+1}>
        <span style={{transform:`scaleX(${(index+1)/steps.length})`}}/>
      </div>
    </div>
    {onJump&&<nav className="plan-step-names" aria-label="Jump to plan step">
      {steps.map(({step,label},at)=><Button key={step} presentation="plain" className="plan-step-name" aria-current={at===index?'step':undefined} onClick={()=>{if(at!==index)onJump(step);}}>{label}</Button>)}
    </nav>}
  </>;
}
