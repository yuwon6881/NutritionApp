import type {ReactNode} from 'react';
import type {useFoodBasket} from '../useFoodBasket';
import type {useHistoryWindow} from '../useHistoryWindow';
import {CardFeedback} from './ui/CardFeedback';
import {LogFoodSkeleton} from './LogFoodSkeleton';

/** Shows a step of Log food once the date's diary and its unfinished batch are on this device, and what is missing until then. */
export function LogFoodReady({history,basket,children}:{history:ReturnType<typeof useHistoryWindow>;basket:ReturnType<typeof useFoodBasket>;children:ReactNode}){
  if(!history.state)return history.error
    ?<div className="dialog-step"><CardFeedback tone="warning" title="Diary date unavailable" message="This date is not on this device yet. Connect to load its history." action={{label:'Retry',onClick:history.retry}}/></div>
    :<LogFoodSkeleton label="Opening this diary date…"/>;
  if(!basket.ready)return <LogFoodSkeleton label="Restoring your unfinished food batch…"/>;
  if(basket.storageError)return <div className="dialog-step">
    <CardFeedback title="Could not save batch on this device" message={basket.storageError} action={{label:'Retry saving this batch',onClick:()=>void basket.retrySave().catch(()=>{})}}/>
    {children}
  </div>;
  return children;
}
