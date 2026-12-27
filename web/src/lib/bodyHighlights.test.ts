import {describe,expect,it} from 'vitest';
import type {BodyRecord} from '../types';
import {bodyHighlights,latestFigures,signedChange} from './bodyHighlights';

const record=(date:string,measurements:Partial<BodyRecord['measurements']>,kg:number|null,extra:Partial<BodyRecord>={})=>({
  id:date,date,measurements,photos:[],weightContext:{scaleKg:kg,trendKg:null},...extra,
}) as unknown as BodyRecord;

describe('signedChange',()=>{
  it('signs a change with a true minus and drops one that rounds to nothing',()=>{
    expect(signedChange(-1.4)).toBe('−1.4');
    expect(signedChange(2)).toBe('+2');
    expect(signedChange(.04)).toBeNull();
    expect(signedChange(null)).toBeNull();
  });
});

describe('bodyHighlights',()=>{
  it('keeps one order and leaves a missing figure unknown rather than zero',()=>{
    expect(bodyHighlights(record('2026-12-01',{waistCm:81.2},null),'kg').map(item=>[item.label,item.value,item.unit]))
      .toEqual([['Weight',null,'kg'],['Body fat',null,'%'],['Waist','81.2','cm']]);
  });

  it('reads in pounds and inches for a pounds account, and falls back to the trend weight',()=>{
    const item=record('2026-12-01',{waistCm:81.28},null,{weightContext:{scaleKg:null,trendKg:80} as BodyRecord['weightContext']});
    expect(bodyHighlights(item,'lb').map(figure=>figure.value)).toEqual(['176.4',null,'32']);
  });
});

describe('latestFigures',()=>{
  it('fills the summary with whatever else is recorded, up to the limit',()=>{
    const figures=latestFigures([record('2026-12-22',{leftCalfCm:37,chestCm:101,neckCm:37.5,waistCm:81},82)],'kg');
    expect(figures.map(figure=>figure.label)).toEqual(['Waist','Chest','Neck']);
  });

  it('takes each figure from the newest record that holds it and names what it is compared with',()=>{
    const figures=latestFigures([
      record('2026-12-22',{waistCm:81},82),
      record('2026-12-01',{bodyFatPercent:18,waistCm:82.4},83),
      record('2026-10-01',{bodyFatPercent:20},85),
    ],'kg');
    expect(figures.map(({label,value,change,since,date})=>({label,value,change,since,date}))).toEqual([
      {label:'Body fat',value:'18',change:'−2',since:'2026-10-01',date:'2026-12-01'},
      {label:'Waist',value:'81',change:'−1.4',since:'2026-12-01',date:'2026-12-22'},
    ]);
  });

  it('never compares body fat across two methods, and omits a figure nobody recorded',()=>{
    const figures=latestFigures([
      record('2026-12-22',{bodyFatPercent:17},null,{bodyFatMethod:'dexa'}),
      record('2026-12-01',{bodyFatPercent:20},null,{bodyFatMethod:'scale'}),
    ],'kg');
    expect(figures).toEqual([expect.objectContaining({label:'Body fat',value:'17',change:null,since:null})]);
  });

  it('keeps the readings that compare with the latest, oldest first and in the unit shown',()=>{
    const [fat,waist]=latestFigures([
      record('2026-12-22',{bodyFatPercent:17,waistCm:81.28},null,{bodyFatMethod:'tape'}),
      record('2026-12-01',{bodyFatPercent:21},null,{bodyFatMethod:'scale'}),
      record('2026-11-01',{bodyFatPercent:18,waistCm:83.82},null,{bodyFatMethod:'tape'}),
    ],'lb');
    expect(fat.readings).toEqual([{date:'2026-11-01',value:18},{date:'2026-12-22',value:17}]);
    expect(waist.readings.map(reading=>Math.round(reading.value))).toEqual([33,32]);
  });
});
