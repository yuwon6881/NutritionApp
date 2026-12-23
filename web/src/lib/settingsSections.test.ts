import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {forgetConnectionReturn,rememberConnectionReturn,settingsSectionOnArrival} from './settingsSections';

describe('the Settings section shown on arrival',()=>{
  beforeEach(()=>{
    const saved=new Map<string,string>();
    vi.stubGlobal('sessionStorage',{
      getItem:(key:string)=>saved.get(key)??null,
      setItem:(key:string,value:string)=>void saved.set(key,value),
      removeItem:(key:string)=>void saved.delete(key),
    });
  });
  afterEach(()=>vi.unstubAllGlobals());

  it('is the menu for an ordinary visit',()=>{
    expect(settingsSectionOnArrival('',false)).toBeNull();
    expect(settingsSectionOnArrival('?theme=dark',false)).toBeNull();
  });

  it('is Connected apps on the way to or back from Google Health',()=>{
    expect(settingsSectionOnArrival('',true)).toBe('connections');
    expect(settingsSectionOnArrival('?google_health=connected',false)).toBe('connections');
  });

  it('is Connected apps after a Workout connection, whether it finished or was canceled',()=>{
    expect(settingsSectionOnArrival('?central_error=access_denied',false)).toBe('connections');
    rememberConnectionReturn();
    expect(settingsSectionOnArrival('',false)).toBe('connections');
    forgetConnectionReturn();
    expect(settingsSectionOnArrival('',false)).toBeNull();
  });

  it('falls back to the menu where session storage is blocked',()=>{
    vi.stubGlobal('sessionStorage',{getItem:()=>{throw new Error('blocked');},setItem:()=>{throw new Error('blocked');},removeItem:()=>{throw new Error('blocked');}});
    rememberConnectionReturn();
    forgetConnectionReturn();
    expect(settingsSectionOnArrival('',false)).toBeNull();
  });
});
