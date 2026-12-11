import {useMemo,useState} from 'react';
import type {EnergyUnit,Entry,MutationConflict} from '../../types';
import {indexConflictsByDate} from '../../lib/mutationConflicts';
import {api,ApiError} from '../../lib/api';
import {displayEnergy,energyLabel} from '../../lib/units';
import {longDate,number} from '../../lib/format';
import {Button} from '../ui/Button';
import {CardFeedback} from '../ui/CardFeedback';
import {Modal} from '../ui/Modal';

const changeLabels={profile:'Profile change',settings:'Nutrition settings change',entry:'Food diary change',food:'Saved food change',weight:'Weigh-in change',weight_move:'Weigh-in move',day:'Day status change'};

export function ConflictReviewDialog({conflicts,onResolve,onReapply,onClose,energyUnit}:{conflicts:readonly MutationConflict[];onResolve:(ids:string[])=>Promise<void>;onReapply:(id:string,revision:number)=>Promise<void>;onClose:()=>void;energyUnit:EnergyUnit}){
  const [confirmingId,setConfirmingId]=useState<string>();
  const [confirmingAll,setConfirmingAll]=useState(false);
  const [comparison,setComparison]=useState<Entry|null>();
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
    if(conflict.mutation.kind!=='entry'||conflict.mutation.delete)return;
    setSaving(true);
    try{
      setComparison(await api<Entry>(`/diary/entries/${encodeURIComponent(conflict.mutation.recordId)}`));
    }catch(ex){
      if(ex instanceof ApiError&&ex.status===404)setComparison(null);
      else setError((ex as Error).message);
    }
    finally{setSaving(false);}
  };
  const apply=async(id:string,revision:number)=>{
    setSaving(true);setError('');
    try{await onReapply(id,revision);setConfirmingId(undefined);}
    catch(ex){setError((ex as Error).message);}
    finally{setSaving(false);}
  };
  const foodValues=(entry:Partial<Entry>)=>[
    entry.name,entry.date&&longDate(entry.date),entry.time,
    entry.quantity!=null?`${number(entry.quantity,3)} ${entry.unit==='g'?(entry.measure??'g'):(entry.portionLabel??'serving')}`:null,
    entry.calories!=null?`${displayEnergy(entry.calories,energyUnit)} ${energyLabel(energyUnit)}`:null,
    ...(['protein','carbs','fat','fiber'] as const).map(key=>entry[key]!=null?`${number(entry[key],1)} g ${key}`:null),
  ].filter(Boolean).join(' · ');

  return <Modal open onClose={onClose} title="Review sync conflicts"
    description={conflicts.length?'Unsent edits stay on this device until reviewed.':undefined} width="lg" preventDismiss={saving}>
    {conflicts.length===0
      ?<div className="conflict-review-empty"><p>All edits reviewed.</p><div className="conflict-review-actions"><Button variant="primary" onClick={onClose}>Done</Button></div></div>
      :<div className="conflict-review-content">
        {error&&<CardFeedback title="Could not update conflict" message={error}/>}
        {groups.map(([date,items])=><section className="conflict-review-group" key={date} aria-label={date==='undated'?'Other changes':longDate(date)}>
          <h3>{date==='undated'?'Other changes':longDate(date)}</h3>
          <ul className="conflict-review-list">
            {items.map(conflict=>{
              const food=conflict.mutation.kind==='entry'?conflict.mutation.data as Partial<Entry>|null:null;
              return <li className="conflict-review-item" key={conflict.id}>
              <div><h4>{food?.name??changeLabels[conflict.mutation.kind]}</h4>
                {confirmingId===conflict.id&&(food&&!conflict.mutation.delete
                  ?<><p>My edit · {foodValues(food)}</p><p>Saved version · {comparison?foodValues(comparison):saving?'Loading…':'Unavailable'}</p></>
                  :<p className="conflict-review-confirm-copy">Discard this unsent edit?</p>)}
              </div>
              <div className="conflict-review-actions">
                {confirmingId===conflict.id
                  ?<><Button variant="tertiary" disabled={saving} onClick={()=>setConfirmingId(undefined)}>Cancel</Button>
                    <Button variant="destructive" disabled={saving} onClick={()=>void resolve([conflict.id])}>Keep saved version</Button>
                    {comparison&&<Button variant="primary" disabled={saving} onClick={()=>void apply(conflict.id,comparison.revision)}>Apply mine</Button>}</>
                  :<Button variant="secondary" disabled={saving} onClick={()=>void review(conflict)}>Resolve this change</Button>}
              </div>
            </li>;
            })}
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
