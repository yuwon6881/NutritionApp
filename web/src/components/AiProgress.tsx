import {Check, Clock, ListChecks, LoaderCircle} from 'lucide-react';
import type {AiMode} from './useFoodScanDraft';

const working:Record<AiMode,{saved:string;now:string;detail:string;next:string}>={
  description:{saved:'Description saved on this device',now:'Estimating your meal',detail:'Foods, portions and nutrition',next:'You check it before anything is logged'},
  photo:{saved:'Photo saved on this device',now:'Estimating your meal',detail:'Foods, portions and nutrition',next:'You check it before anything is logged'},
  label:{saved:'Photo saved on this device',now:'Reading the label',detail:'Serving size, calories and nutrients',next:'You check the values against the pack'},
};

/** Where a request stands. Only what is known is ticked: the input is saved before it is sent, then one answer is awaited. */
export function AiProgress({mode,active}:{mode:AiMode;active:boolean}){
  const {saved,now,detail,next}=working[mode];
  return <div className="ai-progress">
    <ol>
      <li data-state="done"><span className="ai-progress-mark"><Check size={15} strokeWidth={3} aria-hidden="true"/></span><span>{saved}</span></li>
      <li data-state={active?'current':'waiting'}><span className="ai-progress-mark">{active?<LoaderCircle size={16} className="spin-icon" aria-hidden="true"/>:<Clock size={15} aria-hidden="true"/>}</span><span><strong>{active?now:'Waiting for the result'}</strong><small>{active?detail:'Resume to check on it now.'}</small></span></li>
      <li data-state="next"><span className="ai-progress-mark"><ListChecks size={15} aria-hidden="true"/></span><span>{next}</span></li>
    </ol>
    <p className="ai-form-hint">You can leave and return later.</p>
  </div>;
}
