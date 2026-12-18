import {describe,expect,it} from 'vitest';
import {canOpenFromCache} from './startupCache';

describe('canOpenFromCache',()=>{
  const base={cached:true,sameSessionAccount:false,online:true,native:false};
  it('never opens without a cached workspace',()=>{
    expect(canOpenFromCache({...base,cached:false,native:true})).toBe(false);
    expect(canOpenFromCache({...base,cached:false,online:false})).toBe(false);
  });
  it('opens the Android app from cache while a cold server wakes',()=>{
    expect(canOpenFromCache({...base,native:true})).toBe(true);
  });
  it('lets a browser open from cache only with a live-session hint or offline',()=>{
    expect(canOpenFromCache(base)).toBe(false);
    expect(canOpenFromCache({...base,sameSessionAccount:true})).toBe(true);
    expect(canOpenFromCache({...base,online:false})).toBe(true);
  });
});
