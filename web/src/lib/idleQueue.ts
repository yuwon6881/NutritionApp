type Task=()=>Promise<unknown>|void;

/** A page that is never quite idle still gets its next task after this long. */
const LATEST_MS=3000;
/** Browsers without `requestIdleCallback` (Safari) wait this long between tasks instead. */
const PAUSE_MS=250;

/**
 * Runs `tasks` in order, one per idle moment, each after the one before has finished. Preparing the rest of the app in one
 * go would hold the screen for about as long as a tap is noticed; one page at a time leaves room for the tap in between.
 * Returns a function that drops what has not started.
 */
export function runWhenIdle(tasks:readonly Task[],firstDelay=0):()=>void{
  let stopped=false;
  let cancel=()=>{};
  const idle=(run:()=>void,delay:number)=>{
    if(typeof window.requestIdleCallback==='function'){
      const id=window.requestIdleCallback(run,{timeout:LATEST_MS+delay});
      cancel=()=>window.cancelIdleCallback(id);
      return;
    }
    const id=window.setTimeout(run,delay||PAUSE_MS);
    cancel=()=>window.clearTimeout(id);
  };
  const next=(index:number)=>{
    if(stopped||index>=tasks.length)return;
    idle(()=>{
      // A failed task is not worth holding up the rest: opening that page loads it again.
      void Promise.resolve().then(tasks[index]).catch(()=>{}).then(()=>next(index+1));
    },index===0?firstDelay:0);
  };
  next(0);
  return()=>{stopped=true;cancel();};
}
