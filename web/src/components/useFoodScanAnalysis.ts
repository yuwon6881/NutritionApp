import {useEffect,useRef,useState} from 'react';
import type {AiFood} from '../types';
import {scanMealTime} from '../lib/foodDiary';
import {deliverFoodScan,watchFoodScan} from '../lib/foodScanQueue';
import {requestFoodScanEstimate,resumeAccountFoodScan,type FoodScanDraft} from '../lib/foodScans';
import {hapticTick} from '../lib/haptics';
import type {useFoodBasket} from '../useFoodBasket';
import type {PendingBarcode,useFoodScanDraft} from './useFoodScanDraft';

/**
 * Follows one AI request from the food dialog. While the person watches, its outcome opens here; once
 * they leave, close, or start another scan, the scan inbox finishes it in the background instead.
 */
export function useFoodScanAnalysis({open,accountId,date,inView,scan,basket,pendingBarcode,initialTime,zone,resetAction,onLabel,onBatch}:{
  open:boolean;
  accountId:string;
  date:string;
  /** The Analyze form is the step on screen. */
  inView:boolean;
  scan:ReturnType<typeof useFoodScanDraft>;
  basket:ReturnType<typeof useFoodBasket>;
  pendingBarcode:PendingBarcode|undefined;
  initialTime:string|undefined;
  zone:string|undefined;
  resetAction:()=>void;
  onLabel:(food:AiFood,request:FoodScanDraft)=>void;
  onBatch:(request:FoodScanDraft,count:number)=>void;
}){
  const [action,setAction]=useState<'prepare'|'analyze'|null>(null);
  const attempt=useRef(0);
  const view=useRef(false);
  view.current=open&&inView;
  useEffect(()=>()=>{view.current=false;},[]);
  const watching=(id:string)=>view.current&&document.visibilityState==='visible'&&scan.scanDraftRef.current?.id===id;
  const mealTimeFor=(draft:FoodScanDraft)=>draft.mealTime??initialTime??scanMealTime(draft,zone);

  const prepare=async(photo:()=>Promise<string>)=>{
    const id=++attempt.current;
    setAction('prepare');
    try{await scan.attachPhoto(await photo());}
    finally{if(attempt.current===id)setAction(null);}
  };

  const submit=async()=>{
    let request:{id:string;release:(handled:boolean)=>void}|undefined;
    let sent=false;
    let handled=false;
    try{
      const {estimate,requestDraft}=await requestFoodScanEstimate({
        ready:scan.ready,
        currentDraft:scan.scanDraftRef.current,
        date,
        mode:scan.mode,
        description:scan.description,
        photo:scan.photo,
        pendingBarcode,
        persist:async draft=>{
          request={id:draft.id,release:watchFoodScan(draft.id)};
          await scan.persist({...draft,mealTime:draft.mealTime??initialTime});
          sent=true;
        },
        settle:scan.settle,
        resumeJob:(draft,newSubmission)=>resumeAccountFoodScan(accountId,draft,newSubmission),
      });
      if(!watching(requestDraft.id))return;
      if(requestDraft.mode==='label'){
        if(estimate.foods.length!==1)throw new Error('The nutrition label must identify exactly one product. Retake the label photo and try again.');
        onLabel(estimate.foods[0],requestDraft);
      }else{
        // Null means the inbox or another tab already moved these foods; the batch on disk has them either way.
        await deliverFoodScan(accountId,requestDraft,mealTimeFor);
        await basket.reload();
        onBatch(requestDraft,estimate.foods.length);
      }
      handled=true;
      hapticTick('success');
    }catch(error){
      if(sent&&request&&!watching(request.id))return;
      handled=scan.scanDraftRef.current?.status!=='submitted';
      throw error;
    }finally{
      request?.release(handled);
    }
  };

  const analyze=async()=>{
    const id=++attempt.current;
    setAction('analyze');
    try{await submit();}
    finally{if(attempt.current===id)setAction(null);}
  };

  /** Frees the form while the current scan carries on in the background. */
  const startAnother=async()=>{
    attempt.current++;
    resetAction();
    setAction(null);
    await scan.park();
  };

  // Closing the dialog hands a running scan to the inbox, so the next open starts with an empty form.
  const leave=useRef(startAnother);
  leave.current=startAnother;
  useEffect(()=>{
    if(open||scan.scanDraftRef.current?.status!=='submitted')return;
    void leave.current().catch(()=>{ /* Still saved in the date's slot; recovery finishes it there. */ });
  },[open]);

  return {action,prepare,analyze,startAnother};
}
