import {afterEach, describe, expect, it, vi} from 'vitest';
import {Capacitor} from '@capacitor/core';
import {fetchWithAvailabilityRecovery,setNativeReadVisibility} from './availabilityRecovery';

afterEach(()=>{setNativeReadVisibility(true);vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});

describe('temporary service availability',()=>{
  it('accepts empty success responses even when the browser exposes a body stream',async()=>{
    const response=new Response(null,{status:204});
    Object.defineProperty(response,'body',{value:{}});
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(response));
    expect((await fetchWithAvailabilityRecovery('/api/photos/delete',{method:'POST'},false,20000)).status).toBe(204);
  });
  it('uses one deadline across attempts rather than restarting the clock',async()=>{
    vi.useFakeTimers();
    const fetch=vi.fn().mockImplementation((_url:string,options:RequestInit)=>new Promise<Response>((resolve,reject)=>{
      const timer=setTimeout(()=>resolve(new Response('',{status:429})),4000);
      options.signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(options.signal?.reason);},{once:true});
    }));
    vi.stubGlobal('fetch',fetch);
    const result=fetchWithAvailabilityRecovery('/api/auth/me',{},true,12000);
    const rejected=expect(result).rejects.toMatchObject({name:'TimeoutError'});
    await vi.advanceTimersByTimeAsync(12000);
    await rejected;
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('returns a cooldown immediately when Retry-After cannot fit the deadline',async()=>{
    vi.useFakeTimers();
    const fetch=vi.fn().mockResolvedValue(new Response('',{status:429,headers:{'Retry-After':'60'}}));
    vi.stubGlobal('fetch',fetch);
    expect((await fetchWithAvailabilityRecovery('/api/auth/me',{},true,15000)).status).toBe(429);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('retries gateway 429s on explicitly safe reads and sync passes',async()=>{
    vi.useFakeTimers();
    const fetch=vi.fn().mockResolvedValueOnce(new Response('No available instance',{status:429}))
      .mockResolvedValueOnce(new Response('{}'));
    vi.stubGlobal('fetch',fetch);
    const result=fetchWithAvailabilityRecovery('/api/integrations/google-health/sync',{method:'POST'},true);
    await vi.advanceTimersByTimeAsync(4999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await result).status).toBe(200);
  });
  it('honors Retry-After and stops after two retries',async()=>{
    vi.useFakeTimers();
    const fetch=vi.fn().mockImplementation(()=>Promise.resolve(new Response('{}',{status:429,headers:{'Retry-After':'10'}})));
    vi.stubGlobal('fetch',fetch);
    const result=fetchWithAvailabilityRecovery('/api/auth/me',{},true);
    await vi.advanceTimersByTimeAsync(9999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10001);
    expect((await result).status).toBe(429);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
  it('never repeats an ordinary mutation',async()=>{
    const fetch=vi.fn().mockResolvedValue(new Response('{}',{status:429}));
    vi.stubGlobal('fetch',fetch);
    expect((await fetchWithAvailabilityRecovery('/api/sync',{method:'POST'},false)).status).toBe(429);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('gives a resumed history read a fresh deadline and reports a real foreground timeout',async()=>{
    vi.useFakeTimers();
    vi.spyOn(Capacitor,'isNativePlatform').mockReturnValue(true);
    const page=Object.assign(new EventTarget(),{visibilityState:'visible'});
    const visibility=(value:string)=>{page.visibilityState=value;page.dispatchEvent(new Event('visibilitychange'));};
    vi.stubGlobal('document',page);
    const fetch=vi.fn((_url:string,options:RequestInit)=>new Promise<Response>((_resolve,reject)=>{
      options.signal?.addEventListener('abort',()=>reject(options.signal?.reason),{once:true});
    }));
    vi.stubGlobal('fetch',fetch);
    const pending=fetchWithAvailabilityRecovery('/api/progress/summary?period=month',{},false,20000);
    const failed=expect(pending).rejects.toMatchObject({name:'TimeoutError'});
    await vi.advanceTimersByTimeAsync(19000);
    visibility('hidden');
    await vi.advanceTimersByTimeAsync(60000);
    expect(fetch).toHaveBeenCalledTimes(1);
    visibility('visible');
    await vi.advanceTimersByTimeAsync(19999);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await failed;
  });
  it('cancels a hidden diary read when the caller moves away',async()=>{
    vi.spyOn(Capacitor,'isNativePlatform').mockReturnValue(true);
    const page=Object.assign(new EventTarget(),{visibilityState:'hidden'});
    vi.stubGlobal('document',page);
    const fetch=vi.fn();
    vi.stubGlobal('fetch',fetch);
    const controller=new AbortController();
    const pending=fetchWithAvailabilityRecovery('/api/diary?from=today',{signal:controller.signal},false,20000);
    controller.abort();
    await expect(pending).rejects.toMatchObject({name:'AbortError'});
    expect(fetch).not.toHaveBeenCalled();
  });
  it('restarts a read on Android foreground even when WebView visibility never changed',async()=>{
    vi.spyOn(Capacitor,'isNativePlatform').mockReturnValue(true);
    vi.stubGlobal('document',Object.assign(new EventTarget(),{visibilityState:'visible'}));
    const fetch=vi.fn().mockImplementationOnce((_url:string,options:RequestInit)=>new Promise<Response>((_resolve,reject)=>{
      options.signal?.addEventListener('abort',()=>reject(options.signal?.reason),{once:true});
    })).mockResolvedValueOnce(new Response('{}'));
    vi.stubGlobal('fetch',fetch);
    const pending=fetchWithAvailabilityRecovery('/api/diary',{},false,20000);
    setNativeReadVisibility(false);
    await new Promise(resolve=>setTimeout(resolve,0));
    expect(fetch).toHaveBeenCalledTimes(1);
    setNativeReadVisibility(true);
    expect((await pending).ok).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('cancels a pending retry when the caller is aborted',async()=>{
    vi.useFakeTimers();
    const controller=new AbortController();
    const fetch=vi.fn().mockResolvedValue(new Response('{}',{status:429}));
    vi.stubGlobal('fetch',fetch);
    const result=fetchWithAvailabilityRecovery('/api/auth/me',{signal:controller.signal},true);
    const rejected=expect(result).rejects.toMatchObject({name:'AbortError'});
    await vi.advanceTimersByTimeAsync(1);
    controller.abort();
    await rejected;
    await vi.advanceTimersByTimeAsync(10000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
