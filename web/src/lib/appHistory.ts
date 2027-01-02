/**
 * In-app Back behaviour for the PWA and the Android shell.
 *
 * History holds three kinds of entry:
 * - page entries (`__nutritionPage`, `__nutritionDepth`) pushed by top-level navigation;
 * - one entry per open Modal (`__nutritionModal`, owned by ui/Modal), listing every dialog
 *   open beneath it so a stale nested entry is never read as leaving an outer dialog;
 * - a guard entry (`__nutritionGuard`, counting the guards up to it) while any lighter layer — selection
 *   mode, a dialog step, a popover — wants Back: one for the page's layers and one for each dialog's own,
 *   so a step of a dialog opened over selection mode still gets its Back before the dialog does. Layers
 *   are consumed innermost first.
 *
 * Page entries carry shareable paths. Modal and guard entries keep the current URL.
 */
export type HistoryState=Record<string,unknown>;

export interface HistoryPort {
  readonly state:unknown;
  pushState(state:HistoryState,unused:string,url?:string):void;
  replaceState(state:HistoryState,unused:string,url?:string):void;
  back():void;
}

export const pagePaths={today:'/',food:'/food-log',coach:'/coach',settings:'/settings',energy:'/energy',weight:'/weight',activity:'/activity',body:'/body'} as const;
const pathFor=(page:string)=>pagePaths[page as keyof typeof pagePaths];

export const PAGE_KEY='__nutritionPage';
export const DEPTH_KEY='__nutritionDepth';
export const MODAL_KEY='__nutritionModal';
export const GUARD_KEY='__nutritionGuard';
/** Every dialog open at this entry, outermost first; `MODAL_KEY` names the innermost. */
export const MODAL_STACK_KEY='__nutritionModals';

export function modalStack(state:HistoryState):string[]{
  const stack=state[MODAL_STACK_KEY];
  return Array.isArray(stack)?stack.filter((item):item is string=>typeof item==='string'):[];
}

/** The entry a dialog pushes over `state`: it becomes the innermost open dialog. */
export function withModalEntry(state:HistoryState,token:string):HistoryState{
  return {...state,[MODAL_KEY]:token,[MODAL_STACK_KEY]:[...modalStack(state).filter(item=>item!==token),token]};
}

/** How many guards stand at or beneath an entry; a dialog's entry copies the count of what it opened over. */
function guardCount(state:HistoryState){
  return Number(state[GUARD_KEY]??0);
}

export function readState(port:HistoryPort):HistoryState{
  const state=port.state;
  return state&&typeof state==='object'&&!Array.isArray(state)?{...state as HistoryState}:{};
}

/** True when the current entry belongs to a dialog or layer rather than a page. */
export function isLayerEntry(state:HistoryState){
  return MODAL_KEY in state||GUARD_KEY in state;
}

/** Longer than any browser takes to step back; only a page that refuses to move waits this long. */
const BACK_LANDS_WITHIN_MS=300;
/** True from the first step asked for until history has come to rest and everything that waited has run. */
let travelling=false;
/** Steps asked for and not sent yet. */
let steps=0;
let sent=false;
let restTimer=0;
let waiting:Array<()=>void>=[];

const rest=()=>{
  travelling=false;sent=false;
  window.removeEventListener('popstate',landed);
  const ready=waiting;
  waiting=[];
  ready.forEach(run=>run());
};
const send=()=>{
  if(sent||!steps)return;
  const by=steps;
  steps=0;sent=true;
  window.addEventListener('popstate',landed);
  window.clearTimeout(restTimer);
  restTimer=window.setTimeout(landed,BACK_LANDS_WITHIN_MS);
  window.history.go(-by);
};
const landed=()=>{
  if(!sent)return;
  sent=false;
  window.clearTimeout(restTimer);
  if(steps)send();
  // After every other listener has seen where the step ended.
  else restTimer=window.setTimeout(rest,0);
};

/**
 * Takes the current entry out of history. Everything that leaves in one update goes in a single move, because a browser may
 * drop all but one of several `back()` calls in a row. That lands a moment later, so whatever opens meanwhile goes through
 * `whenHistoryRests`.
 */
export function stepBack():void{
  travelling=true;steps+=1;
  if(sent)return;
  window.clearTimeout(restTimer);
  queueMicrotask(send);
}

/**
 * Runs `run` once no step back is on its way, at once when none is. A dialog that added its entry sooner would see that
 * very entry leave, take it for the person's Back, and close again. Returns a function that drops `run`.
 */
export function whenHistoryRests(run:()=>void):()=>void{
  if(!travelling){run();return()=>{};}
  waiting.push(run);
  return()=>{waiting=waiting.filter(item=>item!==run);};
}

export function pageDepth(state:HistoryState){
  return typeof state[DEPTH_KEY]==='number'?state[DEPTH_KEY] as number:0;
}

export type HardwareBackAction='history-back'|'home'|'exit';

/** Back unwinds dialogs, layers, then pages; only the Dashboard root leaves the app. */
export function hardwareBackAction(state:Record<string,unknown>):HardwareBackAction{
  if(isLayerEntry(state)||pageDepth(state)>0)return 'history-back';
  const page=state[PAGE_KEY];
  return page===undefined||page==='today'?'exit':'home';
}

export interface BackCoordinator {
  /** Registers the innermost Back handler; returns its removal. */
  register(handler:()=>void):()=>void;
  /** Handles a popstate. Returns true when a layer consumed it. */
  handlePop():boolean;
  /** Records a page change without stacking it on top of a layer entry. */
  pushPage(page:string):void;
  replacePage(page:string,updateUrl?:boolean):void;
  hasLayers():boolean;
  /**
   * Runs `action` once no guard removal is travelling through history. A dialog opened while the
   * removal is pending would have its own entry popped by it and close at once, so openers that
   * also dismiss a layer wait here. Runs immediately when nothing is pending.
   */
  afterLayersSettle(action:()=>void):void;
}

/** `whenRests` holds back a new layer's guard while history is still on its way somewhere; see `whenHistoryRests`. */
export function createBackCoordinator(port:HistoryPort,whenRests:(run:()=>void)=>()=>void=run=>{run();return()=>{};}):BackCoordinator{
  /** `over` is the dialog a layer belongs to, or '' for the page's own. */
  const handlers:Array<{run:()=>void;over:string}>=[];
  /** The `over` of every guard in history, outermost first. */
  let guards:string[]=[];
  let removingGuard=false;
  let settled:Array<()=>void>=[];

  const flushSettled=()=>{
    if(removingGuard)return;
    const actions=settled;
    settled=[];
    actions.forEach(action=>action());
  };

  const pushGuard=(over:string)=>{
    guards.push(over);
    port.pushState({...readState(port),[GUARD_KEY]:guards.length},'');
  };

  // A layer can register while an earlier guard removal is still travelling
  // through history; that pop re-adds the guard instead of racing it.
  const sync=()=>{
    if(removingGuard)return;
    const layer=handlers.at(-1);
    const guard=guards.at(-1);
    if(layer&&!guards.includes(layer.over))pushGuard(layer.over);
    else if(guard!==undefined&&!handlers.some(handler=>handler.over===guard)){
      const inHistory=guardCount(readState(port))>=guards.length;
      guards.pop();
      if(inHistory){
        removingGuard=true;
        port.back();
      }
    }
  };

  return {
    register(run){
      const handler={run,over:''};
      const drop=whenRests(()=>{
        handler.over=modalStack(readState(port)).at(-1)??'';
        handlers.push(handler);
        sync();
      });
      return()=>{
        drop();
        const index=handlers.indexOf(handler);
        if(index<0)return;
        handlers.splice(index,1);
        sync();
      };
    },
    handlePop(){
      if(removingGuard){
        removingGuard=false;
        sync();
        flushSettled();
        return true;
      }
      const left=guardCount(readState(port));
      // A Modal entry above the guard was popped; the Modal handles its own entry.
      if(left>=guards.length)return false;
      guards=guards.slice(0,left);
      handlers.at(-1)?.run();
      // A handler that keeps its layer (a protected step) or reveals another keeps Back armed.
      // Removing a layer inside the handler may already have re-armed through sync().
      const layer=handlers.at(-1);
      if(layer&&!guards.includes(layer.over))pushGuard(layer.over);
      return true;
    },
    pushPage(page){
      const state=readState(port);
      const entry={[PAGE_KEY]:page,[DEPTH_KEY]:pageDepth(state)+1};
      if(GUARD_KEY in state){
        // Replacing the guard keeps Back from returning to a layer that is about to unmount.
        port.replaceState(entry,'',pathFor(page));
        guards=[];
      }else port.pushState(entry,'',pathFor(page));
    },
    replacePage(page,updateUrl=false){
      // Browsers keep history state across a reload; a stale dialog or guard
      // key must not make the fresh page look like it has a layer open.
      const state=readState(port);
      port.replaceState({[PAGE_KEY]:page,[DEPTH_KEY]:pageDepth(state)},'',updateUrl?pathFor(page):undefined);
      guards=[];
    },
    hasLayers:()=>handlers.length>0,
    afterLayersSettle(action){
      settled.push(action);
      flushSettled();
    },
  };
}

let browserCoordinator:BackCoordinator|null=null;

export function backCoordinator():BackCoordinator{
  if(!browserCoordinator){
    browserCoordinator=createBackCoordinator({
      get state(){return window.history.state as unknown;},
      pushState:(state,unused,url)=>window.history.pushState(state,unused,url),
      replaceState:(state,unused,url)=>window.history.replaceState(state,unused,url),
      back:stepBack,
    },whenHistoryRests);
    window.addEventListener('popstate',()=>{browserCoordinator?.handlePop();});
  }
  return browserCoordinator;
}
export const BACK_TO_HOME_EVENT = 'nutrition-back-home';
