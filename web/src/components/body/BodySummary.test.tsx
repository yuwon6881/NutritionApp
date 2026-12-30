import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import type {BodyRecord} from '../../types';
import {MeasurementsCard} from './BodySummary';

const record=(date:string,measurements:Partial<BodyRecord['measurements']>):BodyRecord=>({id:date,revision:1,date,measurements,photos:[],deleted:false} as unknown as BodyRecord);
const render=(records:BodyRecord[])=>renderToStaticMarkup(<MeasurementsCard records={records} loaded error="" onRetry={()=>{}} weightUnit="kg" onAdd={()=>{}} onHistory={()=>{}}/>);
const august=record('2026-08-15',{waistCm:86,neckCm:38});
const september=record('2026-09-26',{waistCm:84,neckCm:37.5});

it('states the two dates once when every figure was taken on them',()=>{
  const html=render([september,august]);
  expect(html).toContain('Change from ');
  expect(html).toMatch(/<span class="sr-only">since Aug/);
});

it('dates only the figure that was last measured on other days',()=>{
  const july=record('2026-07-20',{neckCm:38.5});
  const full={chestCm:101,waistCm:84,hipsCm:96,bodyFatPercent:18};
  const html=render([record('2026-09-26',{...full,neckCm:37.5}),record('2026-08-15',{...full,waistCm:86,hipsCm:97,bodyFatPercent:20,chestCm:102}),july]);
  expect(html).toContain('Change from ');
  expect(html.match(/since Jul/g)).toHaveLength(1);
  expect(html.match(/<span class="sr-only">since Aug/g)).toHaveLength(3);
});

it('says when a figure the newest record lacks was last measured',()=>{
  const full={chestCm:101,waistCm:84,hipsCm:96,bodyFatPercent:18};
  const before={...full,waistCm:86,hipsCm:97,bodyFatPercent:20,chestCm:102,neckCm:38};
  const html=render([record('2026-09-26',full),record('2026-09-10',{neckCm:37}),record('2026-08-15',before)]);
  expect(html).toContain('on Sep 10');
  expect(html).toContain('Change from ');
});

it('never gives an older reading the date of a newer record that lacks it',()=>{
  for(const newest of [record('2026-10-03',{}),record('2026-10-03',{waistCm:83})]){
    const html=render([newest,september,august]);
    expect(html).not.toContain('Change from ');
    expect(html).not.toContain('sr-only">since');
    expect(html).toContain('since Aug');
  }
});
