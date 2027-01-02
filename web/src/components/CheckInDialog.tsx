import {useEffect,useRef,useState} from 'react';
import type {NutritionStore} from '../useNutritionStore';
import {api,ApiError} from '../lib/api';
import {Button} from './ui/Button';
import {CardFeedback} from './ui/CardFeedback';
import {FormError} from './ui/FormError';
import {Modal} from './ui/Modal';
import {Spoken} from './ui/Spoken';
import {CoachWait} from './ui/CoachMotion';
import {useCoachProposal} from '../useCoachProposal';
import {unitsFor} from '../lib/units';
import {CheckInCalorieChange,calorieChangeText} from './CheckInCalorieChange';
import {contextAdjustmentSummary} from '../lib/weighInEvidence';
import {useAsyncAction} from './ui/useAsyncAction';
import {confirmLabel} from '../lib/checkInLabels';
import {checkInReason} from '../lib/checkInSummary';
import {CheckInDetails} from './CheckInDetails';

const REFRESH_FAILED='Your plan is active. The latest view could not be loaded.';

export interface CheckInDialogProps {
  open:boolean;
  store:NutritionStore;
  onClose:()=>void;
  restoreFocus?:HTMLElement|null;
}

export function CheckInDialog({open,store,onClose,restoreFocus}:CheckInDialogProps){
  const {busy:declining,run:runDecline,pending:decliningPending}=useAsyncAction();
  const [declineError,setDeclineError]=useState('');
  const declineId=useRef<{id:string;revision:number}|undefined>(undefined);
  const proposalFlow=useCoachProposal({store,onAccepted:onClose});
  const {proposal,operation,error,setError,loadProposal,acceptProposal,acceptance,online,pending}=proposalFlow;

  useEffect(()=>{
    if(!open)return;
    setDeclineError('');setError('');
    void loadProposal();
  },[open,loadProposal,setError]);

  const decline=async()=>{
    if(!proposal||decliningPending||!online||pending)return;
    setDeclineError('');
    const input=declineId.current??{id:crypto.randomUUID(),revision:proposal.revision};declineId.current=input;
    try{
      await runDecline(async()=>{
        await api('/coach/decline',input);
        declineId.current=undefined;
        try{await store.refresh();}catch{/* The server decision is durable even if the refresh is delayed. */}
      });
      onClose();
    }catch(ex){if(ex instanceof ApiError&&[400,409,422].includes(ex.status))declineId.current=undefined;setDeclineError((ex as Error).message);}
  };

  const result=proposal?.result;
  const changes=proposal?.changes;
  const units=unitsFor(store.state?.settings);
  const adjusted=contextAdjustmentSummary(proposal?.evidence??result?.evidence);
  const busy=['calculating','updating','accepting','refreshing'].includes(operation)||declining;
  const previous=changes?.previousCalories;
  const proposed=changes?.proposedCalories??result?.calories;
  const changed=previous==null||proposed==null||Math.round(previous)!==Math.round(proposed);
  const confirm=confirmLabel({changed,calories:proposed,unit:units.energy,defaultLabel:'Accept'});
  const explanation=(proposal?.holdReason||result?.explanation)?.trim()||adjusted||undefined;
  const reason=checkInReason({holdReason:proposal?.holdReason,changed,adaptive:result?.adaptive,
    reason:result?.explanation,limit:result?.targetLimit,
    correction:result?.effectiveGoal==='maintain'?result.goalRatePercent:0,energyUnit:units.energy});
  return <Modal open={open} onClose={onClose} restoreFocus={restoreFocus} width="md" title="Weekly check-in">
    {!proposal&&(error||operation==='error')?<CardFeedback title="Could not prepare this check-in" message="Your targets stay as they are. Try again shortly."
      action={{label:'Retry',onClick:()=>void loadProposal(),disabled:!online||pending}}/>
    :!proposal?<div className="check-in-loading">
      <p>{operation==='refresh-error'?REFRESH_FAILED:'Preparing your check-in…'}</p>
      {operation==='calculating'&&<CoachWait label="Calculating calories…" active/>}
      {operation==='refreshing'&&<CoachWait label="Refreshing calories…" active/>}
    </div>:<div className="check-in-dialog-content">
      <CheckInCalorieChange previous={previous} proposed={proposed} unit={units.energy}/>
      {reason.text&&<p className="check-in-context">{reason.text}</p>}
      <CheckInDetails evidence={proposal.evidence??result?.evidence} maintenance={{previous:changes?.previousExpenditure,current:result?.expenditure}} explanation={explanation} detail={reason.detail} energyUnit={units.energy}/>
      <FormError title="Check-in not finished" message={error||declineError}/>
      <div className="modal-actions">
        <Button variant="secondary" disabled={busy||decliningPending||!online||pending||!!acceptance.current} onClick={()=>void decline()}>
          {declining?'Declining…':'Decline'}
        </Button>
        <Button variant="primary" disabled={busy||decliningPending||!online||pending||!proposal.canAccept||!!acceptance.current} onClick={()=>void acceptProposal()}>
          {operation==='accepting'?'Accepting…':confirm}
        </Button>
      </div>
    </div>}
    <Spoken text={proposal?calorieChangeText(previous,proposed,units.energy):operation==='refresh-error'?REFRESH_FAILED:''}/>
  </Modal>;
}
