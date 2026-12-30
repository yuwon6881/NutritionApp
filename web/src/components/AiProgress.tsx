import type {AiMode} from './useFoodScanDraft';
import {WorkingLine} from './ui/WorkingLine';

const working:Record<AiMode,string>={
  description:'Estimating your meal',
  photo:'Estimating your meal',
  label:'Reading the label',
};

/**
 * Where a request stands: one line that moves and one sentence. There is no list of steps and no
 * percentage, because one answer is awaited and its length is not known.
 */
export function AiProgress({mode,active}:{mode:AiMode;active:boolean}){
  return <div className="ai-progress">
    <WorkingLine still={!active}/>
    <div role="status">
      <strong>{active?working[mode]:'Waiting for the result'}</strong>
      <p>{active?'You can leave and return later.':'Resume to check on it now.'}</p>
    </div>
  </div>;
}
