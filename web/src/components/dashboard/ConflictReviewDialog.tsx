import {useMemo,useState} from 'react';
import type {Mutation,MutationConflict,UnitPreferences} from '../../types';
import {indexConflictsByDate,type ConflictRetry} from '../../lib/mutationConflicts';
import {discardPrompt,hasComparison,type ConflictReview} from '../../lib/conflictReview';
import {loadConflictReview} from '../../lib/loadConflictReview';
import {longDate} from '../../lib/format';
import {CheckCheck} from 'lucide-react';
import {Button} from '../ui/Button';
import {CardFeedback} from '../ui/CardFeedback';
import {EmptyState} from '../ui/EmptyState';
import {Modal} from '../ui/Modal';
import {SkeletonBlock} from '../ui/Skeleton';

const changeLabels={profile:'Profile change',settings:'Nutrition settings change',entry:'Food diary change',food:'Saved food change',weight:'Weigh-in change',weight_move:'Weigh-in move',day:'Day status change'};

/** The record's own name where it has one; weigh-ins are told apart by the date they are grouped under. */
function changeTitle({kind,data}:Mutation):string{
  const name=kind==='entry'||kind==='food'?(data as {name?:string}|null)?.name:undefined;
  return name??changeLabels[kind];
}

function Comparison({op,comparison,loading}:{op:Mutation;comparison?:ConflictReview;loading:boolean}){
  if(!hasComparison(op))return <p className="conflict-review-confirm-copy">{discardPrompt(op)}</p>;
  if(comparison)return <>
    <div className="conflict-review-versions">
      <p><strong>My edit</strong><span className="sr-only"> · </span>{comparison.mine}</p>
      <p><strong>Saved version</strong><span className="sr-only"> · </span>{comparison.saved}</p>
    </div>
    {comparison.replaces&&<p>Also replaced by mine · {comparison.replaces}</p>}
    {comparison.blocked&&<p className="conflict-review-confirm-copy">{comparison.blocked}</p>}
  </>;
  if(!loading)return <p>The saved version could not be loaded.</p>;
  return <div className="conflict-review-loading" aria-busy="true">
    <span className="sr-only" role="status">Loading the saved version…</span>
    <SkeletonBlock width="72%"/><SkeletonBlock width="80%"/>
  </div>;
}

export function ConflictReviewDialog({conflicts,onResolve,onReapply,onClose,units}:{conflicts:readonly MutationConflict[];onResolve:(ids:string[])=>Promise<void>;onReapply:(id:string,reviewed:ConflictRetry)=>Promise<void>;onClose:()=>void;units:UnitPreferences}){
  const [confirmingId,setConfirmingId]=useState<string>();
  const [confirmingAll,setConfirmingAll]=useState(false);
  const [comparison,setComparison]=useState<ConflictReview>();
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const groups=useMemo(()=>indexConflictsByDate(conflicts),[conflicts]);

  const resolve=async(ids:string[])=>{
    setSaving(true);setError('');
    try{
      await onResolve(ids);
      setConfirmingId(undefined);setConfirmingAll(false);
    }catch{
      setError('Could not update saved changes. The unsent edits are still on this device.');
    }finally{setSaving(false);}
  };

  const review=async(conflict:MutationConflict)=>{
    setConfirmingAll(false);setConfirmingId(conflict.id);setComparison(undefined);setError('');
    if(!hasComparison(conflict.mutation))return;
    setSaving(true);
    try{setComparison(await loadConflictReview(conflict.mutation,units));}
    catch(ex){setError((ex as Error).message);}
    finally{setSaving(false);}
  };
  const apply=async(id:string,reviewed:ConflictRetry)=>{
    setSaving(true);setError('');
    try{await onReapply(id,reviewed);setConfirmingId(undefined);}
    catch(ex){setError((ex as Error).message);}
    finally{setSaving(false);}
  };

  return <Modal open onClose={onClose} title="Review sync conflicts"
    description={conflicts.length?'Unsent edits stay on this device until reviewed.':undefined} width="lg" preventDismiss={saving}>
    {conflicts.length===0
      ?<><EmptyState size="compact" icon={CheckCheck} title="All edits reviewed." description="Nothing on this device is waiting for an answer."/><div className="modal-actions"><Button variant="primary" onClick={onClose}>Done</Button></div></>
      :<div className="conflict-review-content">
        {error&&<CardFeedback title="Could not update conflict" message={error}/>}
        {groups.map(([date,items])=><section className="conflict-review-group" key={date} aria-label={date==='undated'?'Other changes':longDate(date)}>
          <h3>{date==='undated'?'Other changes':longDate(date)}</h3>
          <ul className="conflict-review-list">
            {items.map(conflict=><li className="conflict-review-item" data-open={confirmingId===conflict.id||undefined} key={conflict.id}>
              <div><h4>{changeTitle(conflict.mutation)}</h4>
                {confirmingId===conflict.id&&<Comparison op={conflict.mutation} comparison={comparison} loading={saving}/>}
              </div>
              <div className="conflict-review-actions">
                {confirmingId===conflict.id
                  ?<><Button variant="tertiary" disabled={saving} onClick={()=>setConfirmingId(undefined)}>Cancel</Button>
                    <Button variant="destructive" disabled={saving} onClick={()=>void resolve([conflict.id])}>Keep saved version</Button>
                    {comparison?.retry&&<Button variant="primary" disabled={saving} onClick={()=>void apply(conflict.id,comparison.retry!)}>Apply mine</Button>}</>
                  :<Button variant="secondary" disabled={saving} onClick={()=>void review(conflict)}>Resolve this change</Button>}
              </div>
            </li>)}
          </ul>
        </section>)}
        {conflicts.length>1&&<div className="conflict-review-bulk">
          {confirmingAll
            ?<><p role="alert">Discard all {conflicts.length} unsent edits?</p>
              <div className="conflict-review-actions"><Button variant="tertiary" disabled={saving} onClick={()=>setConfirmingAll(false)}>Cancel</Button>
                <Button variant="destructive" disabled={saving} onClick={()=>void resolve(conflicts.map(conflict=>conflict.id))}>Keep saved version for all</Button></div></>
            :<Button variant="destructive" disabled={saving} onClick={()=>{setConfirmingId(undefined);setConfirmingAll(true);}}>Resolve all {conflicts.length} changes</Button>}
        </div>}
      </div>}
  </Modal>;
}
