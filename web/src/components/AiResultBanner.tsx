import {Check, MessageSquareText} from 'lucide-react';
import type {AiMode} from './useFoodScanDraft';

/** What an AI request came from, kept beside its answer while the person checks it. */
export type AiArrival={mode:AiMode;photo:string|null;count:number;keys:readonly string[]};

/** Heads a review that AI filled in: the photo it came from, what was found, and what to check. */
export function AiResultBanner({arrival}:{arrival:AiArrival}){
  const {mode,photo,count}=arrival;
  return <div className="ai-result" data-mode={mode}>
    <span className="ai-result-thumb">
      {photo?<img src={`data:image/jpeg;base64,${photo}`} alt={mode==='label'?'Your label photo':'Your meal photo'}/>:<MessageSquareText size={22} aria-hidden="true"/>}
      <span className="ai-result-tick" aria-hidden="true"><Check size={12} strokeWidth={3.5}/></span>
    </span>
    <div>
      <strong>{mode==='label'?'Label read':`${count} ${count===1?'food':'foods'} found`}</strong>
      <p>{mode==='label'?'Check the values against the pack.':'Portions are estimates. Check them before logging.'}</p>
    </div>
  </div>;
}
