import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {BodyPage,BodyRecord} from '../types';
import {resetDatabaseConnectionForTests} from './local';
import {forgetOpenedBodyPage,openedBodyPage,openSavedBodyPage,readSavedBodyPage,saveBodyPage} from './savedBodyPage';
import {memoryDatabase} from './testDatabase';

const page=(waistCm:number,over:Partial<BodyPage>={})=>({accountId:'a',records:[{id:'r1',date:'2026-12-20',measurements:{waistCm}} as BodyRecord],nextCursor:null,hasMore:false,...over}) as BodyPage;
let memory:ReturnType<typeof memoryDatabase>;
beforeEach(()=>{memory=memoryDatabase(['meta']);vi.stubGlobal('indexedDB',memory.factory);resetDatabaseConnectionForTests();});
afterEach(()=>{vi.unstubAllGlobals();resetDatabaseConnectionForTests();});

describe('the Body records kept on this device',()=>{
  it('come back for the account they belong to, and for no other',async()=>{
    expect(await readSavedBodyPage('a')).toBeUndefined();
    await saveBodyPage('a',page(79.5));
    expect(await readSavedBodyPage('a')).toEqual(page(79.5));
    expect(await readSavedBodyPage('b')).toBeUndefined();
  });

  it('are written again only when they changed',async()=>{
    await saveBodyPage('a',page(79.5));
    const written=memory.rows('meta').get('body:a');
    await saveBodyPage('a',page(79.5));
    expect(memory.rows('meta').get('body:a')).toBe(written);
    await saveBodyPage('a',page(78.9));
    expect((await readSavedBodyPage('a'))!.records[0].measurements.waistCm).toBe(78.9);
  });

  it('count as none when what is stored cannot be read as a list',async()=>{
    memory.rows('meta').set('body:a',{records:null});
    expect(await readSavedBodyPage('a')).toBeUndefined();
  });

  it('are at hand without waiting once they were opened at start, for that account only',async()=>{
    await saveBodyPage('a',page(79.5));
    expect(openedBodyPage('a')).toBeUndefined();
    await openSavedBodyPage('a');
    expect(openedBodyPage('a')).toEqual(page(79.5));
    expect(openedBodyPage('b')).toBeUndefined();
    forgetOpenedBodyPage();
    expect(openedBodyPage('a')).toBeUndefined();
  });
});
