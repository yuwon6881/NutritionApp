import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {runWhenIdle} from './idleQueue';

const turn=()=>new Promise(resolve=>setTimeout(resolve));

describe('preparing pages while the app is idle',()=>{
  let waiting:(()=>void)[]=[];
  beforeEach(()=>{
    waiting=[];
    vi.stubGlobal('window',{requestIdleCallback:(run:()=>void)=>waiting.push(run),cancelIdleCallback:()=>{waiting=[];}});
  });
  afterEach(()=>vi.unstubAllGlobals());
  const idleMoment=async()=>{waiting.splice(0).forEach(run=>run());await turn();};

  it('starts one task per idle moment, and the next only after it has finished',async()=>{
    const done:string[]=[];
    let finish=()=>{};
    runWhenIdle([()=>{done.push('first');return new Promise<void>(resolve=>{finish=resolve;});},()=>{done.push('second');}]);
    expect(done).toEqual([]);
    await idleMoment();
    expect(done).toEqual(['first']);
    await idleMoment();
    expect(done).toEqual(['first']);
    finish();await turn();
    await idleMoment();
    expect(done).toEqual(['first','second']);
  });

  it('carries on after a task that failed',async()=>{
    const second=vi.fn();
    runWhenIdle([()=>Promise.reject(new Error('offline')),()=>{throw new Error('broken');},second]);
    await idleMoment();await idleMoment();await idleMoment();
    expect(second).toHaveBeenCalledOnce();
  });

  it('drops what has not started when it is stopped',async()=>{
    const second=vi.fn();
    const stop=runWhenIdle([()=>{},second]);
    await idleMoment();
    stop();
    await idleMoment();
    expect(second).not.toHaveBeenCalled();
  });
});
