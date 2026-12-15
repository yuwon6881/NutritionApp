import {useState} from 'react';
import {Calendar,ChevronDown} from 'lucide-react';
import type {ProgressPeriod} from '../../types';
import {today} from '../../lib/format';
import {progressRange} from '../../lib/progress';
import {SelectField} from '../ui/Field';
import {DatePicker} from '../ui/DatePicker';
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
  const isCustom=period.startsWith('range:');
  const selectedYear=period===`range:${year}-01-01:${end}`?String(year):(/^range:(\d{4})-01-01:\1-12-31$/.exec(period)?.[1]??'');
  const valid=from.length===10&&from>='2000-01-01'&&from<=to&&to<=end&&to.length===10;
  return <details className="disclosure history-range-disclosure" data-active={isCustom||undefined} open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary className="disclosure-trigger history-range-trigger">
      <span className="history-range-trigger-label">
        <Calendar size={15} className="history-range-trigger-icon" aria-hidden="true"/>
        <span>{isCustom?initial.start+' – '+initial.end:'Choose dates or a calendar year'}</span>
      </span>
      <ChevronDown size={16} className="disclosure-chevron" aria-hidden="true"/>
    </summary>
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
      <DatePicker label={label+' from'} min="2000-01-01" max={end} value={from} onChange={setFrom}/>
      <DatePicker label={label+' through'} min={from} max={end} value={to} onChange={setTo}/>
      <Button variant="primary" disabled={!valid} onClick={()=>onPeriod(`range:${from}:${to}`)}>Apply dates</Button>
    </div>}
  </details>;
}
