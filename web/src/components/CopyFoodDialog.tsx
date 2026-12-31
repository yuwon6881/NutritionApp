import {shiftDate} from '../lib/energyBalance';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Calendar} from 'lucide-react';
import type {Entry} from '../types';
import {normalizeTime,timeLabel} from '../lib/foodDiary';
import {Button} from './ui/Button';
import {DatePicker} from './ui/DatePicker';
import {Field} from './ui/Field';
import {Form} from './ui/Form';
import {FormError} from './ui/FormError';
import {Modal} from './ui/Modal';
import {useAsyncAction} from './ui/useAsyncAction';

export interface CopyFoodDialogProps {
  open:boolean;
  entry:Entry;
  currentDate:string;
  onClose:()=>void;
  onCopy:(entry:Entry,date:string,time:string|null)=>Promise<void>|void;
  restoreFocus?:HTMLElement|null;
}

export function CopyFoodDialog({open,entry,currentDate,onClose,onCopy,restoreFocus}:CopyFoodDialogProps){
  const latestDate=shiftDate(currentDate,1);
  const [destinationDate,setDestinationDate]=useState(entry.date);
  const [destinationTime,setDestinationTime]=useState(entry.time??'');
  const [error,setError]=useState('');
  const {busy,run,reset,pending:busyPending}=useAsyncAction();
  const initial=useRef({date:entry.date,time:entry.time??''});

  useEffect(()=>{
    if(!open)return;
    const next={date:entry.date,time:entry.time??''};
    setDestinationDate(next.date);
    setDestinationTime(next.time);
    setError('');
    initial.current=next;
    reset();
  },[open,entry,reset]);

  const validDate=destinationDate>='2000-01-01'&&destinationDate<=latestDate;
  const submit=async(event?:FormEvent)=>{
    event?.preventDefault();
    if(busyPending)return;
    const time=normalizeTime(destinationTime);
    if(!validDate){setError('Choose a date from 2000 through tomorrow.');return;}
    if(time===undefined){setError('Choose a valid meal time, or leave it blank.');return;}
    setError('');
    try{
      await run(async()=>{await onCopy(entry,destinationDate,time);});
      onClose();
    }catch(ex){setError((ex as Error).message);}
  };
  const copyToToday=async()=>{
    const time=normalizeTime(entry.time);
    if(time===undefined)return;
    setDestinationDate(currentDate);
    setDestinationTime(entry.time??'');
    setError('');
    try{
      await run(async()=>{await onCopy(entry,currentDate,time);});
      onClose();
    }catch(ex){setError((ex as Error).message);}
  };
  const dirty=destinationDate!==initial.current.date||destinationTime!==initial.current.time;

  return <Modal
    open={open}
    onClose={onClose}
    restoreFocus={restoreFocus}
    title="Copy food"
    description={entry.name}
    width="sm"
    dirty={dirty}
  >
    <div className="copy-food-dialog">
      {entry.date!==currentDate&&<div className="action-sheet-options modal-shortcut">
        <Button type="button" variant="secondary" size="lg" className="action-sheet-item" onClick={()=>void copyToToday()} disabled={busyPending}>
          <span className="action-sheet-item-icon"><Calendar size={20} aria-hidden="true"/></span>
          <span className="action-sheet-item-text">
            <strong>Copy to today</strong>
            <small>{entry.time?`Keep ${timeLabel(entry.time)}`:'No meal time'}</small>
          </span>
        </Button>
      </div>}
      <Form onSubmit={event=>void submit(event)} className="dialog-form">
        <DatePicker
          id="copy-food-date"
          name="destinationDate"
          label="Copy to date" missing="Choose a date."
          value={destinationDate}
          min="2000-01-01"
          max={latestDate}
          required
          validate={()=>validDate?undefined:'Choose a date from 2000 through tomorrow.'}
          onChange={value=>{setDestinationDate(value);setError('');}}
        />
        <Field
          id="copy-food-time"
          name="destinationTime"
          type="time"
          label="Copy to time (optional)"
          value={destinationTime}
          onChange={event=>{setDestinationTime(event.target.value);setError('');}}
          validate={()=>destinationTime&&!normalizeTime(destinationTime)?'Choose a valid meal time, or leave it blank.':undefined}
        />
        <FormError title="Not copied" message={error}/>
        <div className="modal-actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busyPending}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busyPending}>{busy?'Copying…':'Copy'}</Button>
        </div>
      </Form>
    </div>
  </Modal>;
}
