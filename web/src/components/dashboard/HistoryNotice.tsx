import {CardFeedback} from '../ui/CardFeedback';
import {useOnlineStatus} from '../ui/useOnlineStatus';
import type {NutritionStore} from '../../useNutritionStore';
import type {ProgressSummary} from '../../types';

type History={summary?:ProgressSummary;error:string;loading:boolean;retry:()=>Promise<void>};

/** Says when the history behind a card is an older saved copy, or could not be read at all. */
export function HistoryNotice({store,history}:{store:NutritionStore;history:History}){
  const online=useOnlineStatus();
  if(store.error)return null;
  if(history.error)return <CardFeedback tone="warning" title={history.summary?'Saved history shown.':'History unavailable'} message={history.error}
    action={{label:history.loading?'Reconnecting…':'Retry connection',onClick:()=>void history.retry(),disabled:history.loading}}/>;
  if(!online&&history.summary?.weight.historyUnavailable)return <CardFeedback tone="info" message="Showing weigh-ins saved on this device. History unavailable offline."/>;
  return null;
}
