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
  /** The foods to copy, all from one day. */
  entries:Entry[];
  currentDate:string;
  onClose:()=>void;
  /** `time` is undefined when each food keeps its own. */
  onCopy:(entries:Entry[],date:string,time:string|null|undefined)=>Promise<void>|void;
  restoreFocus?:HTMLElement|null;
}

export function CopyFoodDialog({open,entries,currentDate,onClose,onCopy,restoreFocus}:CopyFoodDialogProps){
  const latestDate=shiftDate(currentDate,1);
  const sourceDate=entries[0]?.date??currentDate;
  const sourceTime=entries[0]?.time??'';
  const hasMultipleTimes=new Set(entries.map(entry=>entry.time??'')).size>1;
  const [destinationDate,setDestinationDate]=useState(sourceDate);
  const [destinationTime,setDestinationTime]=useState(sourceTime);
  const [keepOriginalTimes,setKeepOriginalTimes]=useState(hasMultipleTimes);
  const [error,setError]=useState('');
  const {busy,run,reset,pending:busyPending}=useAsyncAction();
  const initial=useRef({date:sourceDate,time:sourceTime});

  useEffect(()=>{
    if(!open)return;
    setDestinationDate(sourceDate);
    setDestinationTime(sourceTime);
    setKeepOriginalTimes(hasMultipleTimes);
    setError('');
    initial.current={date:sourceDate,time:sourceTime};
    reset();
  },[open,sourceDate,sourceTime,hasMultipleTimes,reset]);

  const validDate=destinationDate>='2000-01-01'&&destinationDate<=latestDate;
  const submit=async(event?:FormEvent)=>{
    event?.preventDefault();
    if(busyPending)return;
    const time=normalizeTime(destinationTime);
    if(!validDate){setError('Choose a date from 2000 through tomorrow.');return;}
    if(time===undefined&&!keepOriginalTimes){setError('Choose a valid meal time, or leave it blank.');return;}
    setError('');
    try{
      await run(async()=>{await onCopy(entries,destinationDate,keepOriginalTimes?undefined:time);});
      onClose();
    }catch(ex){setError((ex as Error).message);}
  };
  const copyToToday=async()=>{
    const time=hasMultipleTimes?undefined:normalizeTime(sourceTime);
    if(time===undefined&&!hasMultipleTimes)return;
    setError('');
    try{
      await run(async()=>{await onCopy(entries,currentDate,time);});
      onClose();
    }catch(ex){setError((ex as Error).message);}
  };
  const dirty=destinationDate!==initial.current.date||destinationTime!==initial.current.time||keepOriginalTimes!==hasMultipleTimes;

  return <Modal
    open={open}
    onClose={onClose}
    restoreFocus={restoreFocus}
    title={entries.length>1?`Copy ${entries.length} foods`:'Copy food'}
    description={entries.length>1?undefined:entries[0]?.name}
    width="sm"
    dirty={dirty}
  >
    <div className="copy-food-dialog">
      {sourceDate!==currentDate&&<div className="action-sheet-options modal-shortcut">
        <Button type="button" variant="secondary" size="lg" className="action-sheet-item" onClick={()=>void copyToToday()} disabled={busyPending}>
          <span className="action-sheet-item-icon"><Calendar size={20} aria-hidden="true"/></span>
          <span className="action-sheet-item-text">
            <strong>Copy to today</strong>
            <small>{hasMultipleTimes?'Keep original times':sourceTime?`Keep ${timeLabel(sourceTime)}`:'No meal time'}</small>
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
        {hasMultipleTimes&&<div className="checks">
          <label className="check-row">
            <input type="checkbox" checked={keepOriginalTimes} onChange={event=>setKeepOriginalTimes(event.target.checked)}/>
            <span>Keep original time for each food</span>
          </label>
        </div>}
        {!keepOriginalTimes&&<Field
          id="copy-food-time"
          name="destinationTime"
          type="time"
          label="Copy to time (optional)"
          value={destinationTime}
          onChange={event=>{setDestinationTime(event.target.value);setError('');}}
          validate={()=>destinationTime&&!normalizeTime(destinationTime)?'Choose a valid meal time, or leave it blank.':undefined}
        />}
        <FormError title="Not copied" message={error}/>
        <div className="modal-actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busyPending}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busyPending}>{busy?'Copying…':'Copy'}</Button>
        </div>
      </Form>
    </div>
  </Modal>;
}
