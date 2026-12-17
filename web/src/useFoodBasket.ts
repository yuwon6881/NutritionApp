import {useState,useEffect,useCallback,useRef} from 'react';
import type {Nutrients,PortionBasis} from './types';
import {
  type BasketLine,
  lineKey,
  lineFromPer100,
} from './lib/foodBasket';
import {rescaleNutrients} from './lib/nutrients';
import {foodBasketDraftKey,isFoodBasketDraftKeyLoaded} from './lib/local';
import {FOOD_BATCH_CHANGED,readFoodBatch,updateFoodBatch,type FoodBatch,type FoodBatchChange} from './lib/foodBatchStore';

export function useFoodBasket(open:boolean,user:string,date:string){
  const [lines,setLines]=useState<BasketLine[]>([]);
  const [ready,setReady]=useState(false);
  const [writable,setWritable]=useState(false);
  const [storageError,setStorageError]=useState('');
  const [loadedKey,setLoadedKey]=useState<string|null>(null);
  /** The meal time this batch will be logged at; undefined until the person or a capture sets one. */
  const [time,setTimeState]=useState<string>();
  /** Foods an estimate added from outside this dialog since it opened. */
  const [arrivals,setArrivals]=useState<string[]>([]);
  const linesRef=useRef(lines);
  const timeRef=useRef<string|undefined>(undefined);
  const draftWrites=useRef(Promise.resolve());
  const commitBatch=useCallback((next:FoodBatch)=>{
    linesRef.current=next.lines;
    setLines(next.lines);
    if(next.time!==undefined&&next.time!==timeRef.current){timeRef.current=next.time;setTimeState(next.time);}
  },[]);

  useEffect(()=>{
    if(!open)return;
    let current=true;
    const key=foodBasketDraftKey(user,date);
    setReady(false);
    setWritable(false);
    setLoadedKey(null);
    setStorageError('');
    linesRef.current=[];
    timeRef.current=undefined;
    setLines([]);
    setTimeState(undefined);
    setArrivals([]);
    void readFoodBatch(user,date).then(saved=>{
      if(current){commitBatch(saved);setWritable(true);setLoadedKey(key);}
    }).catch(()=>{
      if(current){linesRef.current=[];setLines([]);setStorageError('This device could not restore the unfinished food batch. Keep this screen open until it is logged.');}
    }).finally(()=>{
      if(current)setReady(true);
    });
    return()=>{current=false;};
  },[open,user,date,commitBatch]);

  /** Re-reads the saved batch after any write already under way, so an older copy never replaces a newer one. */
  const reload=useCallback(()=>{
    const read=draftWrites.current.catch(()=>undefined).then(async()=>{commitBatch(await readFoodBatch(user,date));});
    draftWrites.current=read.catch(()=>undefined);
    return read;
  },[commitBatch,user,date]);

  useEffect(()=>{
    if(!open||!ready)return;
    const changed=(event:Event)=>{
      const change=(event as CustomEvent<FoodBatchChange>).detail;
      if(change.account!==user||change.date!==date||!change.delivered)return;
      const delivered=change.delivered;
      void reload().then(()=>setArrivals(current=>[...current,...delivered])).catch(()=>{ /* The foods are saved and show on the next open. */ });
    };
    window.addEventListener(FOOD_BATCH_CHANGED,changed);
    return()=>window.removeEventListener(FOOD_BATCH_CHANGED,changed);
  },[open,ready,user,date,reload]);

  const updateLinesDurably=useCallback(async(update:(current:BasketLine[])=>BasketLine[])=>{
    if(!ready||!writable||!isFoodBasketDraftKeyLoaded(loadedKey,user,date))
      throw new Error('The unfinished food batch is not ready to save on this device.');
    const write=draftWrites.current.catch(()=>undefined).then(async()=>{
      commitBatch(await updateFoodBatch(user,date,saved=>({lines:update(saved.lines),time:timeRef.current??saved.time})));
    });
    draftWrites.current=write;
    try{
      await write;
      setStorageError('');
      return linesRef.current;
    }catch(error){
      setStorageError('The unfinished food batch could not be saved on this device. Keep this screen open until it is logged.');
      throw error;
    }
  },[commitBatch,loadedKey,ready,user,date,writable]);

  const setTime=useCallback((next:string)=>{
    timeRef.current=next;
    setTimeState(next);
    // Saving an empty batch keeps no record, so its time is written with the first food instead.
    if(linesRef.current.length)void updateLinesDurably(current=>current).catch(()=>{ /* storageError reports it. */ });
  },[updateLinesDurably]);

  const addLine=useCallback((line:BasketLine)=>updateLinesDurably(current=>current.some(item=>item.key===line.key)?current:[...current,line]),[updateLinesDurably]);

  const persistLine=useCallback(async(line:BasketLine)=>{
    await updateLinesDurably(current=>current.some(item=>item.key===line.key)?current:[...current,line]);
  },[updateLinesDurably]);

  const removeLine=useCallback((key:string)=>updateLinesDurably(current=>current.filter(item=>item.key!==key)),[updateLinesDurably]);

  const updateLineQuantity=useCallback((key:string,quantity:number)=>updateLinesDurably(current=>current.map(item=>item.key===key?rescaleNutrients(item,{quantity}):item)),[updateLinesDurably]);

  const updateLineBasis=useCallback((key:string,next:Partial<PortionBasis>)=>updateLinesDurably(current=>current.map(item=>item.key===key?rescaleNutrients(item,next):item)),[updateLinesDurably]);

  const updateLineUnit=useCallback((key:string,unit:'g'|'serving')=>{
    return updateLineBasis(key,{unit,portionLabel:unit==='g'?null:undefined,portionGrams:unit==='g'?null:undefined});
  },[updateLineBasis]);

  const toggleItem=useCallback((item:Nutrients&{name:string;source:string})=>updateLinesDurably(current=>{
    const key=lineKey(item.name,item.source);
    return current.some(line=>line.key===key)
      ?current.filter(line=>line.key!==key)
      :[...current,lineFromPer100(item)];
  }),[updateLinesDurably]);


  const replaceLine=useCallback((key:string,line:BasketLine)=>updateLinesDurably(current=>current.map(item=>item.key===key?{...line,key}:item)),[updateLinesDurably]);
  const clear=useCallback(()=>updateLinesDurably(()=>[]),[updateLinesDurably]);
  const clearAfterOutboxCommit=useCallback(()=>{
    linesRef.current=[];
    timeRef.current=undefined;
    setLines([]);
    setTimeState(undefined);
    setStorageError('');
  },[]);
  const clearArrivals=useCallback(()=>setArrivals([]),[]);
  const flush=useCallback(()=>draftWrites.current,[]);
  const retrySave=useCallback(async()=>{await updateLinesDurably(current=>current);},[updateLinesDurably]);

  return {
    lines,
    time,
    setTime,
    arrivals,
    clearArrivals,
    reload,
    ready,
    storageError,
    flush,
    retrySave,
    addLine,
    addLineDurably:persistLine,
    removeLine,
    replaceLine,
    updateLineQuantity,
    updateLineBasis,
    updateLineUnit,
    toggleItem,
    clear,
    clearAfterOutboxCommit,
  };
}

export type FoodBasketHook = ReturnType<typeof useFoodBasket>;
