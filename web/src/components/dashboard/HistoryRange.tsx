import {useState} from 'react';
import type {ProgressPeriod} from '../../types';
import {today} from '../../lib/format';
import {progressRange} from '../../lib/progress';
import {Field,SelectField} from '../ui/Field';
import {Button} from '../ui/Button';

export function HistoryRange({period,onPeriod,zone,label}:{period:ProgressPeriod;onPeriod:(period:ProgressPeriod)=>void;zone?:string;label:string}){
  const end=today(zone);
  const initial=progressRange(period,end);
  const [from,setFrom]=useState(initial.start);
  const [to,setTo]=useState(initial.end);
  // Render the controls only while open: closed <details> content still runs theme transitions,
  // and Chromium never settles those for content it is not rendering.
  const [open,setOpen]=useState(false);
  const year=Number(end.slice(0,4));
  const selectedYear=period===`range:${year}-01-01:${end}`?String(year):(/^range:(\d{4})-01-01:\1-12-31$/.exec(period)?.[1]??'');
  const valid=from.length===10&&from>='2000-01-01'&&from<=to&&to<=end&&to.length===10;
  return <details open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{period.startsWith('range:')?initial.start+' – '+initial.end:'Choose dates or a calendar year'}</summary>
    {open&&<div className="history-range">
      <SelectField label={label+' calendar year'} value={selectedYear} onChange={value=>{
        if(!value)return;
        const last=Number(value)===year?end:value+'-12-31';
        setFrom(value+'-01-01');setTo(last);
        onPeriod(`range:${value}-01-01:${last}`);
      }}>
        <option value="">Choose year</option>
        {Array.from({length:year-1999},(_,i)=><option key={year-i} value={year-i}>{year-i}</option>)}
      </SelectField>
      <Field label={label+' from'} type="date" min="2000-01-01" max={end} value={from} onChange={e=>setFrom(e.target.value)}/>
      <Field label={label+' through'} type="date" min={from} max={end} value={to} onChange={e=>setTo(e.target.value)}/>
      <Button disabled={!valid} onClick={()=>onPeriod(`range:${from}:${to}`)}>Apply dates</Button>
    </div>}
  </details>;
}
