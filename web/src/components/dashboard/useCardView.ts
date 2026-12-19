import {useRef,useState} from 'react';
import type {NutritionStore} from '../../useNutritionStore';

type CardViewKey='weightChartView'|'energyChartView'|'activityView'|'todayNutritionView';

/**
 * Holds the user's latest chosen card slide while IndexedDB commits the settings patch,
 * so rapid toggles never drop the final selection or snap back to a stale projection.
 */
export function useCardView<T extends string>(
  store:NutritionStore,
  key:CardViewKey,
  fallback:T,
  controlled?:T,
  onControlled?:(view:T)=>void,
){
  const [pending,setPending]=useState<{view:T;token:number}|null>(null);
  const tokenRef=useRef(0);
  const state=store.state!;
  const savedView=(state.settings?.[key]??fallback) as T;
  const activeView=controlled??pending?.view??savedView;

  const handleViewChange=(next:string)=>{
    const view=next as T;
    onControlled?.(view);
    if(controlled!==undefined||view===activeView)return;
    const token=++tokenRef.current;
    setPending({view,token});
    void Promise.resolve(store.mutate({
      kind:'settings',
      recordId:state.id,
      expectedRevision:state.settings?.revision??0,
      data:{[key]:view},
      delete:false
    })).finally(()=>{
      setPending(current=>current?.token===token?null:current);
    });
  };

  return [activeView,handleViewChange] as const;
}
