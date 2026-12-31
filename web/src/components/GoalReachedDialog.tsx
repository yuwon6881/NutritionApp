import {useRef,useState} from 'react';
import {Flag} from 'lucide-react';
import type {GoalProgress,WeightGoalMetric} from '../types';
import type {NutritionStore} from '../useNutritionStore';
import {api} from '../lib/api';
import {goalOutcome} from '../lib/goalDecision';
import {displayWeight,unitsFor,weightLabel} from '../lib/units';
import {Button} from './ui/Button';
import {FormError} from './ui/FormError';
import {Checkbox} from './ui/Checkbox';
import {Modal} from './ui/Modal';
import {useAsyncAction} from './ui/useAsyncAction';

/** Opened from the Dashboard's Goal card. It records the explicit decision, then hands over to Coach to choose the next plan. */
export function GoalReachedDialog({open,progress,metric,store,onClose,onChooseGoal}:{
  open:boolean;
  progress:GoalProgress|null|undefined;
  metric:WeightGoalMetric;
  store:NutritionStore;
  onClose:()=>void;
  onChooseGoal:()=>void;
}){
  const {run,pending}=useAsyncAction();
  const [error,setError]=useState('');
  const [trendStep,setTrendStep]=useState(false);
  const [rememberChoice,setRememberChoice]=useState(true);
  const decisionId=useRef<string|undefined>(undefined);
  const settings=store.state?.settings;
  const units=unitsFor(settings);
  const shown=(value:number|null|undefined)=>`${displayWeight(value,units.weight,1)} ${weightLabel(units.weight)}`;
  if(!progress)return null;
  const scaleOnly=progress.scaleReached===true&&progress.trendReached!==true&&progress.durationReached!==true;

  const decide=async(decision:'completed'|'await-trend',onSaved?:()=>Promise<unknown>)=>{
    if(pending)return;
    setError('');
    const id=decisionId.current??crypto.randomUUID();decisionId.current=id;
    try{
      await run(async()=>{
        await api('/goal/complete',{id,revision:store.state!.revision,decision});
        decisionId.current=undefined;
        await onSaved?.();
        await store.refresh();
      });
      setTrendStep(false);
      onClose();
      if(decision==='completed')onChooseGoal();
    }catch(ex){setError((ex as Error).message);}
  };

  // The setting follows the decision: arriving first, it would move the account on and the decision would be turned away.
  const waitForTrend=()=>void decide('await-trend',async()=>{
    if(rememberChoice&&settings)
      await store.mutate({kind:'settings',recordId:store.state!.id,expectedRevision:settings.revision,data:{weightGoalMetric:'trend'},delete:false});
  });

  return <Modal open={open} onClose={trendStep?()=>setTrendStep(false):onClose} width="sm" mark={<Flag size={21}/>} tone={trendStep?'primary':'success'} title={trendStep?'Wait for trend weight':goalOutcome(progress,metric)??'Goal reached'}>
    <div>
      {trendStep
        ?<p>This phase goes on until your trend weight gets there too.</p>
        :<p>Your targets stay until you accept a new plan.</p>}
      {progress.mode!=='duration'&&<dl className="modal-figures">
        <div><dt>Scale</dt><dd>{shown(progress.scaleWeight)}</dd></div>
        <div><dt>Trend</dt><dd>{shown(progress.trendWeight)}</dd></div>
        <div><dt>Target</dt><dd>{shown(progress.targetWeight)}</dd></div>
      </dl>}
      {trendStep&&<Checkbox checked={rememberChoice} onChange={setRememberChoice}><span>Use trend weight for future goals too</span></Checkbox>}
      <FormError title="Goal not updated" message={error}/>
      <div className="modal-actions">
        {trendStep
          ?<><Button variant="secondary" disabled={pending} onClick={()=>setTrendStep(false)}>Back</Button><Button variant="primary" disabled={pending} onClick={waitForTrend}>Wait for trend</Button></>
          :<>{scaleOnly&&<Button variant="secondary" disabled={pending} onClick={()=>setTrendStep(true)}>Wait for trend</Button>}<Button variant="primary" disabled={pending} onClick={()=>void decide('completed')}>Complete goal</Button></>}
      </div>
    </div>
  </Modal>;
}
