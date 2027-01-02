import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createBackCoordinator,hardwareBackAction,GUARD_KEY,MODAL_KEY,PAGE_KEY,DEPTH_KEY,isLayerEntry,modalStack,stepBack,whenHistoryRests,withModalEntry,type HistoryPort,type HistoryState} from './appHistory';

/** Minimal session history: back() is asynchronous like the browser's. */
function fakeHistory(initial:HistoryState={[PAGE_KEY]:'today',[DEPTH_KEY]:0}){
  const entries:HistoryState[]=[initial];
  let index=0;
  let pendingBacks=0;
  const port:HistoryPort={
    get state(){return entries[index];},
    pushState(state){entries.splice(index+1);entries.push(state);index=entries.length-1;},
    replaceState(state){entries[index]=state;},
    back(){pendingBacks+=1;},
  };
  return {
    port,
    entries:()=>entries.slice(0,index+1),
    /** Delivers queued back() traversals, invoking onPop for each. */
    flush(onPop:()=>void){
      while(pendingBacks>0){pendingBacks-=1;if(index>0){index-=1;onPop();}}
    },
    /** A user pressing Back. */
    userBack(onPop:()=>void){if(index>0){index-=1;onPop();}},
  };
}

describe('back coordinator',()=>{
  it('records shareable paths for pages and leaves the URL alone for guards',()=>{
    const port=fakeHistory().port;
    const push=vi.spyOn(port,'pushState');
    const coordinator=createBackCoordinator(port);
    coordinator.pushPage('food');
    expect(push).toHaveBeenLastCalledWith({[PAGE_KEY]:'food',[DEPTH_KEY]:1},'','/food-log');
    const remove=coordinator.register(()=>{});
    expect(push).toHaveBeenLastCalledWith(expect.objectContaining({[GUARD_KEY]:1}),'');
    remove();
  });
  it('arms one guard for nested layers and consumes them innermost first',()=>{
    const history=fakeHistory();
    const coordinator=createBackCoordinator(history.port);
    const outer=vi.fn();
    const inner=vi.fn();
    const removeOuter=coordinator.register(outer);
    const removeInner=coordinator.register(inner);
    expect(history.entries().filter(entry=>GUARD_KEY in entry)).toHaveLength(1);

    inner.mockImplementation(()=>removeInner());
    history.userBack(()=>coordinator.handlePop());
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
    // The outer layer is still open, so Back stays armed.
    expect(GUARD_KEY in (history.port.state as HistoryState)).toBe(true);

    outer.mockImplementation(()=>removeOuter());
    history.userBack(()=>coordinator.handlePop());
    expect(outer).toHaveBeenCalledTimes(1);
    expect(history.port.state).toEqual({[PAGE_KEY]:'today',[DEPTH_KEY]:0});
    expect(coordinator.hasLayers()).toBe(false);
  });

  it('removes its guard when the last layer closes without Back',()=>{
    const history=fakeHistory();
    const coordinator=createBackCoordinator(history.port);
    const remove=coordinator.register(()=>{});
    remove();
    const popsSeenByLayers:boolean[]=[];
    history.flush(()=>popsSeenByLayers.push(coordinator.handlePop()));
    expect(popsSeenByLayers).toEqual([true]);
    expect(history.entries()).toEqual([{[PAGE_KEY]:'today',[DEPTH_KEY]:0}]);
  });

  it('re-arms when a layer opens while the previous guard is still being removed',()=>{
    const history=fakeHistory();
    const coordinator=createBackCoordinator(history.port);
    coordinator.register(()=>{})();
    const next=vi.fn();
    coordinator.register(next);
    history.flush(()=>coordinator.handlePop());
    expect(GUARD_KEY in (history.port.state as HistoryState)).toBe(true);
    history.userBack(()=>coordinator.handlePop());
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('holds an action until a pending guard removal has travelled through history',()=>{
    const history=fakeHistory();
    const coordinator=createBackCoordinator(history.port);
    const action=vi.fn();
    coordinator.register(()=>{})();
    coordinator.afterLayersSettle(action);
    expect(action).not.toHaveBeenCalled();
    history.flush(()=>coordinator.handlePop());
    expect(action).toHaveBeenCalledTimes(1);
    coordinator.afterLayersSettle(action);
    expect(action).toHaveBeenCalledTimes(2);
  });

  it('keeps Back armed when a handler declines to close its layer',()=>{
    const history=fakeHistory();
    const coordinator=createBackCoordinator(history.port);
    const protectedLayer=vi.fn();
    coordinator.register(protectedLayer);
    history.userBack(()=>coordinator.handlePop());
    expect(protectedLayer).toHaveBeenCalledTimes(1);
    expect(GUARD_KEY in (history.port.state as HistoryState)).toBe(true);
  });

  it('leaves a Modal entry above the guard to the Modal',()=>{
    const history=fakeHistory();
    const coordinator=createBackCoordinator(history.port);
    const layer=vi.fn();
    coordinator.register(layer);
    history.port.pushState({...(history.port.state as HistoryState),[MODAL_KEY]:'m1'},'');
    history.userBack(()=>coordinator.handlePop());
    expect(layer).not.toHaveBeenCalled();
    expect(GUARD_KEY in (history.port.state as HistoryState)).toBe(true);
  });

  it('gives a step of a dialog its own Back when the dialog was opened over another layer',()=>{
    const history=fakeHistory();
    const coordinator=createBackCoordinator(history.port);
    const pop=()=>{coordinator.handlePop();};
    const selection=vi.fn();
    const removeSelection=coordinator.register(selection);
    const openDialog=()=>history.port.pushState(withModalEntry(history.port.state as HistoryState,'move'),'');
    openDialog();
    const dialogEntry=history.port.state;
    const step=vi.fn();
    let removeStep=coordinator.register(step);
    step.mockImplementation(()=>removeStep());

    // Back leaves the step alone, and the dialog's own entry is the current one again.
    history.userBack(pop);
    expect(step).toHaveBeenCalledOnce();
    expect(selection).not.toHaveBeenCalled();
    expect(history.port.state).toEqual(dialogEntry);

    // The step's own way out removes only its guard.
    removeStep=coordinator.register(step);
    removeStep();
    history.flush(pop);
    expect(history.port.state).toEqual(dialogEntry);
    expect(selection).not.toHaveBeenCalled();

    // The dialog is next, then the selection under it.
    history.userBack(pop);
    expect(selection).not.toHaveBeenCalled();
    selection.mockImplementation(()=>removeSelection());
    history.userBack(pop);
    expect(selection).toHaveBeenCalledOnce();
    expect(history.entries()).toHaveLength(1);
  });

  it('places a layer over the dialog it opened with, also when both had to wait for history',()=>{
    const history=fakeHistory();
    const waiting:Array<()=>void>=[];
    const coordinator=createBackCoordinator(history.port,run=>{waiting.push(run);return()=>{waiting.splice(waiting.indexOf(run),1);};});
    const step=vi.fn();
    coordinator.register(step);
    coordinator.register(vi.fn())();
    expect(waiting).toHaveLength(1);
    expect(history.entries()).toHaveLength(1);
    history.port.pushState(withModalEntry(history.port.state as HistoryState,'food'),'');
    waiting.forEach(run=>run());
    expect(history.entries()).toHaveLength(3);
    history.userBack(()=>coordinator.handlePop());
    expect(step).toHaveBeenCalledOnce();
  });

  it('unwinds to the page when a dialog, its step and the layer under it close together',()=>{
    const history=fakeHistory();
    const coordinator=createBackCoordinator(history.port);
    const removeSelection=coordinator.register(()=>{});
    history.port.pushState(withModalEntry(history.port.state as HistoryState,'move'),'');
    const removeStep=coordinator.register(()=>{});
    removeStep();
    removeSelection();
    history.port.back();
    history.flush(()=>{coordinator.handlePop();});
    expect(history.entries()).toEqual([{[PAGE_KEY]:'today',[DEPTH_KEY]:0}]);
  });

  it('stacks page entries with increasing depth and replaces a guard instead of stacking on it',()=>{
    const history=fakeHistory();
    const coordinator=createBackCoordinator(history.port);
    coordinator.pushPage('food');
    expect(history.port.state).toEqual({[PAGE_KEY]:'food',[DEPTH_KEY]:1});
    coordinator.register(()=>{});
    coordinator.pushPage('progress');
    expect(history.entries()).toEqual([
      {[PAGE_KEY]:'today',[DEPTH_KEY]:0},
      {[PAGE_KEY]:'food',[DEPTH_KEY]:1},
      {[PAGE_KEY]:'progress',[DEPTH_KEY]:2},
    ]);
  });

  it('identifies dialog and layer entries',()=>{
    expect(isLayerEntry({[MODAL_KEY]:'x'})).toBe(true);
    expect(isLayerEntry({[GUARD_KEY]:true})).toBe(true);
    expect(isLayerEntry({[PAGE_KEY]:'food'})).toBe(false);
  });

  it('unwinds dialogs and pages with hardware Back and exits only from the Dashboard root',()=>{
    expect(hardwareBackAction({[PAGE_KEY]:'today',[DEPTH_KEY]:0,[MODAL_KEY]:'m'})).toBe('history-back');
    expect(hardwareBackAction({[PAGE_KEY]:'food',[DEPTH_KEY]:0,[GUARD_KEY]:true})).toBe('history-back');
    expect(hardwareBackAction({[PAGE_KEY]:'progress',[DEPTH_KEY]:2})).toBe('history-back');
    expect(hardwareBackAction({[PAGE_KEY]:'coach',[DEPTH_KEY]:0})).toBe('home');
    expect(hardwareBackAction({[PAGE_KEY]:'today',[DEPTH_KEY]:0})).toBe('exit');
    expect(hardwareBackAction({})).toBe('exit');
  });
});

describe('back coordinator after a reload',()=>{
  it('drops stale dialog and guard keys when recording the first page',()=>{
    const history=fakeHistory({[PAGE_KEY]:'food',[DEPTH_KEY]:3,[MODAL_KEY]:'stale',[GUARD_KEY]:true});
    const coordinator=createBackCoordinator(history.port);
    coordinator.replacePage('today');
    expect(history.port.state).toEqual({[PAGE_KEY]:'today',[DEPTH_KEY]:3});
    expect(isLayerEntry(history.port.state as HistoryState)).toBe(false);
  });
});

describe('dialog entries',()=>{
  it('list every dialog open beneath the innermost one',()=>{
    const page={[PAGE_KEY]:'today',[DEPTH_KEY]:0};
    const outer=withModalEntry(page,'log-food');
    const inner=withModalEntry({...outer,[GUARD_KEY]:true},'camera');
    expect(outer[MODAL_KEY]).toBe('log-food');
    expect(inner[MODAL_KEY]).toBe('camera');
    expect(modalStack(inner)).toEqual(['log-food','camera']);
    // A stale entry left by a nested dialog still belongs to the outer dialog.
    expect(modalStack(inner)).toContain('log-food');
    expect(modalStack(page)).toEqual([]);
    expect(isLayerEntry(inner)).toBe(true);
  });

  it('re-pushing an open dialog does not duplicate it',()=>{
    const entry=withModalEntry(withModalEntry({},'a'),'a');
    expect(modalStack(entry)).toEqual(['a']);
  });
});

describe('stepping back before something else opens',()=>{
  const fakeWindow=()=>{
    const listeners=new Set<()=>void>();
    const go=vi.fn();
    vi.stubGlobal('window',{setTimeout,clearTimeout,history:{go},
      addEventListener:(_:string,listener:()=>void)=>listeners.add(listener),removeEventListener:(_:string,listener:()=>void)=>listeners.delete(listener)});
    return {go,pop:()=>[...listeners].forEach(listener=>listener())};
  };
  beforeEach(()=>{vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});});
  afterEach(async()=>{await Promise.resolve();vi.runAllTimers();vi.useRealTimers();vi.unstubAllGlobals();});

  it('runs at once while nothing is on its way',()=>{
    fakeWindow();
    const run=vi.fn();
    whenHistoryRests(run);
    expect(run).toHaveBeenCalledOnce();
  });

  it('waits for the step to land, and for its other listeners',async()=>{
    const {go,pop}=fakeWindow();
    const run=vi.fn();
    stepBack();
    whenHistoryRests(run);
    await Promise.resolve();
    expect(go.mock.calls).toEqual([[-1]]);
    vi.advanceTimersByTime(100);
    expect(run).not.toHaveBeenCalled();
    pop();
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(run).toHaveBeenCalledOnce();
    pop();vi.runAllTimers();
    expect(run).toHaveBeenCalledOnce();
  });

  it('leaves everything that closes together in one move, and keeps the order of what waits',async()=>{
    const {go,pop}=fakeWindow();
    const order:string[]=[];
    stepBack();
    whenHistoryRests(()=>order.push('dialog'));
    stepBack();
    whenHistoryRests(()=>order.push('its step'));
    await Promise.resolve();
    expect(go.mock.calls).toEqual([[-2]]);
    // Landing there takes one more layer with it, before anything that waits.
    stepBack();
    pop();vi.advanceTimersByTime(0);
    expect(order).toEqual([]);
    expect(go.mock.calls).toEqual([[-2],[-1]]);
    pop();vi.advanceTimersByTime(0);
    expect(order).toEqual(['dialog','its step']);
  });

  it('goes on when no step ever lands, and can be dropped',async()=>{
    fakeWindow();
    const run=vi.fn();
    const dropped=vi.fn();
    stepBack();
    whenHistoryRests(run);
    whenHistoryRests(dropped)();
    await Promise.resolve();
    vi.runAllTimers();
    expect(run).toHaveBeenCalledOnce();
    expect(dropped).not.toHaveBeenCalled();
  });
});
