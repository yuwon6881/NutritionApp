import {Form} from './ui/Form';
import {FormError} from './ui/FormError';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import type {NutritionStore} from '../useNutritionStore';
import type {Entry} from '../types';
import {shiftDate} from '../lib/energyBalance';
import {readableDate,today} from '../lib/format';
import {Button} from './ui/Button';
import {DatePicker} from './ui/DatePicker';
import {Modal} from './ui/Modal';
import {useAsyncAction} from './ui/useAsyncAction';
import {createPasteMutations} from '../lib/useFoodClipboard';
import {UNDO_WINDOW_MS} from '../lib/heldMutations';
import {showUndo} from './ui/UndoToast';

export interface CopyDayDialogProps {
  open:boolean;
  store:NutritionStore;
  sourceDate:string;
  entries:Entry[];
  onClose:()=>void;
  restoreFocus?:HTMLElement|null;
}

export function CopyDayDialog({open,store,sourceDate,entries,onClose,restoreFocus}:CopyDayDialogProps){
  const [destination,setDestination]=useState(sourceDate);
  const {busy,run,pending:busyPending}=useAsyncAction();
  const [error,setError]=useState('');
  const initial=useRef(sourceDate);
  const current=today(store.state!.profile?.timeZone);

  useEffect(()=>{
    if(!open)return;
    setDestination(sourceDate);setError('');initial.current=sourceDate;
  },[open,sourceDate]);

  const copy=async(event:FormEvent)=>{
    event.preventDefault();if(busyPending)return;
    if(destination===sourceDate){setError('Choose a different date.');return;}
    setError('');
    try{
      await run(async()=>{
        const ids=await store.mutateMany(createPasteMutations(entries,destination),{holdMs:UNDO_WINDOW_MS});
        showUndo(`Copied ${entries.length} ${entries.length===1?'food':'foods'}`,()=>store.undo(ids),undefined,()=>void store.releaseHeld(ids));
      });
      onClose();
    }catch(ex){setError((ex as Error).message);}
  };

  return <Modal
    open={open}
    onClose={onClose}
    restoreFocus={restoreFocus}
    title="Copy day"
    description={`${readableDate(sourceDate)} · ${entries.length} ${entries.length===1?'food':'foods'}`}
    dirty={destination!==initial.current}
    width="sm"
  >
    <Form onSubmit={copy} className="dialog-form">
      <DatePicker id="copy-to-date" name="destination" validate={()=>destination===sourceDate?'Choose a different date.':undefined} label="Copy to date" missing="Choose a date." value={destination} min="2000-01-01" max={shiftDate(current,1)} required onChange={setDestination}/>
      <FormError title="Day not copied" message={error}/>
      <div className="modal-actions"><Button type="submit" variant="primary" disabled={busyPending||!entries.length}>{busy?'Copying…':'Copy day'}</Button></div>
    </Form>
  </Modal>;
}
