import {useEffect,useRef,useState} from 'react';
import type {BasketLine} from '../lib/foodBasket';
import {scanMealTime} from '../lib/foodDiary';
import {FOOD_BATCH_CHANGED,listFoodBatches} from '../lib/foodBatchStore';
import {deliverFoodScan,isFoodScanWatched,joinsBatch,listFoodScans,wasFoodScanSeen} from '../lib/foodScanQueue';
import {recoverFoodScansWhenActive} from '../lib/foodScanRecovery';
import {scanInboxItems,type ScanInboxItem} from '../lib/foodScanSummary';
import type {FoodScanDraft} from '../lib/foodScans';

export interface ScanInboxEvents {
  onDelivered:(date:string,lines:BasketLine[])=>void;
  onLabelReady:(scan:FoodScanDraft)=>void;
  onFailed:(scan:FoodScanDraft)=>void;
}

/**
 * Finishes scans nobody is watching: resumes the running ones, moves finished meals into their date's
 * batch, and reports what is left for the person to act on. It only works while the app is visible,
 * so a notice is never spent on a hidden screen.
 */
export function useFoodScanInbox(accountId:string,zone:string|undefined,events:ScanInboxEvents):ScanInboxItem[]{
  const [items,setItems]=useState<ScanInboxItem[]>([]);
  const latest=useRef({zone,events});
  latest.current={zone,events};

  useEffect(()=>recoverFoodScansWhenActive(accountId),[accountId]);

  useEffect(()=>{
    let stopped=false;
    let running=false;
    let again=false;
    // Only a change seen while the app is open is announced; older results just keep their card.
    const statuses=new Map<string,FoodScanDraft['status']>();
    const undeliverable=new Set<string>();
    setItems([]);

    const deliver=async(draft:FoodScanDraft)=>{
      try{
        const lines=await deliverFoodScan(accountId,draft,scan=>scan.mealTime??scanMealTime(scan,latest.current.zone));
        if(lines?.length&&!stopped)latest.current.events.onDelivered(draft.date,lines);
      }catch{
        // The scan is untouched; opening its date still offers the saved review.
        undeliverable.add(draft.id);
      }
    };

    const refresh=async()=>{
      if(stopped||document.visibilityState!=='visible')return;
      if(running){again=true;return;}
      running=true;
      try{
        for(const {draft} of await listFoodScans(accountId)){
          if(stopped)return;
          const before=statuses.get(draft.id);
          if(isFoodScanWatched(draft.id)){statuses.set(draft.id,draft.status);continue;}
          if(joinsBatch(draft)&&!undeliverable.has(draft.id)){await deliver(draft);continue;}
          statuses.set(draft.id,draft.status);
          if(before!=='submitted'||wasFoodScanSeen(draft.id))continue;
          if(draft.status==='review')latest.current.events.onLabelReady(draft);
          else if(draft.status==='failed')latest.current.events.onFailed(draft);
        }
        const [scans,batches]=await Promise.all([listFoodScans(accountId),listFoodBatches(accountId)]);
        if(!stopped)setItems(scanInboxItems(scans,batches));
      }catch{ /* Local storage reports its own failure; the last known items stay. */ }
      finally{
        running=false;
        if(again){again=false;void refresh();}
      }
    };

    const wake=()=>void refresh();
    wake();
    window.addEventListener('nutrition-scan-drafts-changed',wake);
    window.addEventListener(FOOD_BATCH_CHANGED,wake);
    window.addEventListener('focus',wake);
    document.addEventListener('visibilitychange',wake);
    return()=>{
      stopped=true;
      window.removeEventListener('nutrition-scan-drafts-changed',wake);
      window.removeEventListener(FOOD_BATCH_CHANGED,wake);
      window.removeEventListener('focus',wake);
      document.removeEventListener('visibilitychange',wake);
    };
  },[accountId]);

  return items;
}
