import {useEffect,useMemo,useRef,useState} from 'react';
import {X} from 'lucide-react';
import type {NutritionStore} from '../../useNutritionStore';
import {dayDecisions,missingDays} from '../../lib/loggingDay';
import {longDate} from '../../lib/format';
import {energyLabel,unitsFor} from '../../lib/units';
import {Button} from '../ui/Button';
import {CardFeedback} from '../ui/CardFeedback';
import {Checkbox} from '../ui/Checkbox';
import {MotionPanel} from '../ui/Motion';
import {useAsyncAction} from '../ui/useAsyncAction';
import './missed-days.css';

// Decide later holds until the next local day or launch, including while other pages are open.
let deferred:{account:string;day:string}|undefined;
const DOTS=7;

/**
 * Asks what an unlogged past day was, one day at a time, without covering the Dashboard. A copy the server has not
 * confirmed may lack that day's food, so a new question waits for it and then comes into the page. A dot stands for
 * each day still open; they all light up when the answer will hold for every one of them.
 */
export function MissedDaysCard({store,current,confirmed=true}:{store:NutritionStore;current:string;confirmed?:boolean}){
  const state=store.state!;
  const cardRef=useRef<HTMLElement>(null);
  const [remember,setRemember]=useState(false);
  const [later,setLater]=useState(deferred);
  const [error,setError]=useState('');
  const {run,pending}=useAsyncAction();
  const dates=useMemo(()=>missingDays(state,current),[state,current]);
  const date=dates[0];
  const [asked,setAsked]=useState<string>();
  const [waited,setWaited]=useState(!confirmed);
  useEffect(()=>{if(!confirmed)setWaited(true);},[confirmed]);
  useEffect(()=>{setRemember(false);},[date]);

  const asks=(state.settings?.missingDayAction??'ask')==='ask';
  const open=asks&&!!date&&!(later?.account===state.id&&later.day===current)&&(confirmed||asked===date);
  useEffect(()=>{if(open)setAsked(date);},[open,date]);
  if(!open)return null;

  // The card is about to go; the keyboard continues from the page title instead of losing its place.
  const leave=()=>{
    if(cardRef.current?.contains(document.activeElement))document.querySelector<HTMLElement>('[data-page-heading]')?.focus({preventScroll:true});
  };
  const decideLater=()=>{
    leave();
    deferred={account:state.id,day:current};
    setLater(deferred);
  };
  const save=async(status:'fasting'|'not_logged')=>{
    setError('');
    const decided=remember?dates:[date];
    const last=decided.length===dates.length;
    try{
      await run(async()=>{
        const latest=store.state!;
        const decisions=dayDecisions(latest,decided,status);
        if(last)leave();
        await store.mutateMany(remember
          ?[{kind:'settings',recordId:latest.id,expectedRevision:latest.settings?.revision??0,data:{missingDayAction:status},delete:false},...decisions]
          :decisions);
      });
    }catch(ex){setError((ex as Error).message);}
  };

  return <MotionPanel motionKey="missed-days" axis="reveal" animateOnMount={waited}><section ref={cardRef} className="panel missed-days" aria-labelledby="missed-days-title">
    <div className="missed-days-head" aria-live="polite">
      <h2 id="missed-days-title">No food logged for {longDate(date)}</h2>
      {dates.length>1&&<p className="missed-days-left" data-all={remember||undefined}>
        <span className="sr-only">{dates.length} days to review</span>
        {dates.slice(0,DOTS).map(day=><i key={day} aria-hidden="true"/>)}
        {dates.length>DOTS&&<span aria-hidden="true">+{dates.length-DOTS}</span>}
      </p>}
    </div>
    <Button variant="tertiary" size="icon" className="missed-days-later" aria-label="Decide later" title="Decide later" disabled={pending} onClick={decideLater}><X size={18} aria-hidden="true"/></Button>
    {error&&<div className="missed-days-error"><CardFeedback title="Could not save" message={error}/></div>}
    <div className="missed-days-answer"><div className="missed-days-buttons">
      <Button disabled={pending} onClick={()=>void save('fasting')}><strong>Fasting</strong><small>0 {energyLabel(unitsFor(state.settings).energy)}</small></Button>
      <Button disabled={pending} onClick={()=>void save('not_logged')}><strong>Not logged</strong><small><span aria-hidden="true">—</span><span className="sr-only">intake unknown</span></small></Button>
    </div>
    <Checkbox id="missed-days-remember" role="switch" className="missed-days-remember" checked={remember} onChange={setRemember} disabled={pending}>
      <span>
        <strong>Remember my choice</strong>
        <small>{dates.length>1?'Applies to these and future unlogged days.':'Applies to future unlogged days.'}</small>
      </span>
    </Checkbox></div>
  </section></MotionPanel>;
}
