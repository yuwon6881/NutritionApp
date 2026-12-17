import {useEffect,useRef,useState} from 'react';
import {createFoodScanDraft,type FoodScanDraft} from '../lib/foodScans';
import {foodBasketDraftKey,readFoodScanDraft,writeFoodScanDraft} from '../lib/local';
import {parkFoodScan,settleSubmittedFoodScan} from '../lib/foodScanQueue';

export type AiMode='photo'|'label'|'description';
export type PendingBarcode={code:string;purpose:'log'|'recipe'};

/**
 * The AI scan inputs for one diary date, persisted on this device before any
 * upload so a reload or crash never loses a captured photo or a reviewed result.
 */
export function useFoodScanDraft({open,accountId,date,pendingBarcode,onRestore}:{
  open:boolean;
  accountId:string;
  date:string;
  pendingBarcode:PendingBarcode|undefined;
  /** Called with null when a date opens, then with any saved scan found for it. */
  onRestore:(saved:FoodScanDraft|null)=>void;
}){
  const [description,setDescription]=useState('');
  const [mode,setMode]=useState<AiMode>('description');
  const [photo,setPhoto]=useState<string|null>(null);
  const [scanDraft,setScanDraft]=useState<FoodScanDraft|null>(null);
  const scanDraftRef=useRef<FoodScanDraft|null>(null);
  const [loadedKey,setLoadedKey]=useState<string|null>(null);
  const [storageError,setStorageError]=useState('');
  const writes=useRef<Promise<void>>(Promise.resolve());
  const autosaveTimer=useRef<number|undefined>(undefined);
  const onRestoreRef=useRef(onRestore);
  useEffect(()=>{onRestoreRef.current=onRestore;});

  const clearAutosave=()=>{
    if(autosaveTimer.current!==undefined){
      window.clearTimeout(autosaveTimer.current);
      autosaveTimer.current=undefined;
    }
  };

  const queueWrite=(change:Parameters<typeof writeFoodScanDraft>[1])=>{
    const write=writes.current.catch(()=>undefined).then(async()=>{
      if(!await writeFoodScanDraft(accountId,change)||('date' in change&&change.date!==date))return;
      const next='draft' in change?change.draft:null;
      scanDraftRef.current=next;
      setScanDraft(next);
      setStorageError('');
    });
    writes.current=write;
    return write;
  };
  const persist=(draft:FoodScanDraft,autosave=false)=>{if(!autosave)clearAutosave();return queueWrite({draft,autosave});};
  const remove=(targetDate=date,capturedId?:string)=>{clearAutosave();return queueWrite({date:targetDate,capturedId});};

  const releaseSlot=()=>{
    clearAutosave();
    scanDraftRef.current=null;
    setScanDraft(null);
    setDescription('');
    setPhoto(null);
  };

  /** Leaves the running scan to the background and empties the form for the next one. */
  const park=async()=>{
    const running=scanDraftRef.current;
    if(running?.status!=='submitted')return;
    const move=writes.current.catch(()=>undefined).then(async()=>{await parkFoodScan(accountId,running);});
    writes.current=move;
    await move;
    if(scanDraftRef.current?.id===running.id)releaseSlot();
  };

  const settle=async(next:FoodScanDraft)=>{
    clearAutosave();
    await settleSubmittedFoodScan(accountId,next);
    const saved=await readFoodScanDraft(accountId,next.date);
    if(scanDraftRef.current?.id!==next.id)return;
    scanDraftRef.current=saved??null;
    setScanDraft(saved??null);
    if(saved?.status==='review')setPhoto(null);
  };

  useEffect(()=>{
    if(!open)return;
    let current=true;
    const key=foodBasketDraftKey(accountId,date);
    setLoadedKey(null);
    setScanDraft(null);
    scanDraftRef.current=null;
    setStorageError('');
    setDescription('');setMode('description');setPhoto(null);onRestoreRef.current(null);
    void readFoodScanDraft(accountId,date).then(saved=>{
      if(!current)return;
      if(saved){
        scanDraftRef.current=saved;
        setScanDraft(saved);
        setDescription(saved.description);
        setMode(saved.mode);
        setPhoto(saved.imageBase64);
        onRestoreRef.current(saved);
      }
    }).catch(()=>{
      if(current)setStorageError('This device could not check for a saved scan. Keep this screen open until the scan has been reviewed.');
    }).finally(()=>{
      if(current)setLoadedKey(key);
    });
    return()=>{current=false;};
  },[open,accountId,date]);

  useEffect(()=>{
    if(!open)return;
    let current=true;
    const changed=()=>{
      const held=scanDraftRef.current;
      if(!held||held.status==='captured')return;
      void readFoodScanDraft(accountId,date).then(saved=>{
        if(!current||scanDraftRef.current?.id!==held.id)return;
        // Its foods joined the batch, or it was dismissed or parked: the form is free again.
        if(!saved){releaseSlot();return;}
        if(saved.id!==held.id||held.status!=='submitted'||saved.status==='submitted')return;
        scanDraftRef.current=saved;
        setScanDraft(saved);
        if(saved.status==='review')setPhoto(null);
      }).catch(()=>{ /* The draft can still be restored on the next open. */ });
    };
    window.addEventListener('nutrition-scan-drafts-changed',changed);
    return()=>{current=false;window.removeEventListener('nutrition-scan-drafts-changed',changed);};
  },[open,accountId,date]);

  useEffect(()=>{
    if(!open||loadedKey!==foodBasketDraftKey(accountId,date))return;
    const current=scanDraftRef.current;
    const hasContent=!!photo||!!description.trim()||!!pendingBarcode;
    // Opening a saved label review changes the visible editor before its input state settles.
    // Replacing the review requires an explicit capture or analyze action.
    if(current?.status==='review'||current?.status==='submitted')return;
    if(!hasContent){
      if(current?.status==='captured'){
        clearAutosave();
        autosaveTimer.current=window.setTimeout(()=>{autosaveTimer.current=undefined;void remove(date,current.id).catch(()=>setStorageError('The saved scan could not be cleared from this device.'));},250);
        return clearAutosave;
      }
      return;
    }
    const sameInput=current?.date===date&&current.mode===mode&&current.description===description&&
      current.imageBase64===(mode==='description'?null:photo)&&
      JSON.stringify(current.pendingBarcode??null)===JSON.stringify(pendingBarcode??null);
    const canContinueCaptured=current?.status==='captured'&&current.date===date;
    const base=sameInput?current:canContinueCaptured?current:createFoodScanDraft({
      date,mode,description,imageBase64:mode==='description'?null:photo,pendingBarcode:pendingBarcode?{...pendingBarcode}:undefined
    });
    const next={...base,mode,description,imageBase64:mode==='description'?null:photo,pendingBarcode:pendingBarcode?{...pendingBarcode}:undefined};
    clearAutosave();
    autosaveTimer.current=window.setTimeout(()=>{autosaveTimer.current=undefined;void persist(next,true).catch(()=>setStorageError('The scan draft could not be saved on this device. It will not upload until it can be saved.'));},250);
    return clearAutosave;
  },[open,loadedKey,accountId,date,mode,description,photo,pendingBarcode]);

  /** Saves a prepared photo to the device before it becomes the active input. */
  const attachPhoto=async(imageBase64:string)=>{
    const current=scanDraftRef.current;
    if(current?.status==='submitted')throw new Error('Finish the current scan before adding another photo for this date.');
    const next=current?.status==='captured'&&current.date===date&&current.mode===mode
      ?{...current,description,imageBase64,pendingBarcode:pendingBarcode?{...pendingBarcode}:undefined}
      :createFoodScanDraft({date,mode,description,imageBase64,pendingBarcode:pendingBarcode?{...pendingBarcode}:undefined});
    await persist(next);
    setPhoto(imageBase64);
  };

  const ready=loadedKey===foodBasketDraftKey(accountId,date);
  const hasSavedReview=scanDraft?.date===date&&scanDraft.mode===mode&&scanDraft.status==='review'&&!!scanDraft.resultJson&&
    scanDraft.description===description&&JSON.stringify(scanDraft.pendingBarcode??null)===JSON.stringify(pendingBarcode??null);

  return {
    description,setDescription,mode,setMode,photo,setPhoto,
    scanDraft,scanDraftRef,ready,hasSavedReview,storageError,setStorageError,
    persist,settle,remove,attachPhoto,park,
  };
}
