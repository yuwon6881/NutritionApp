import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import type {WeightContextCode} from '../types';
import {weightContextRules} from './weightContext';
import {cleanTrend,countedWeighIns,outlierDates,trendOutcome,unusualWeighIn,weightSignalPolicy,type SignalPoint} from './weightSignal';

type Fixture={
  policy:Record<string,number>;
  contexts:{code:string;label:string;direction:string;temporary:boolean;settleDays:number}[];
  trendCases:{today:string;weights:SignalPoint[];excludedDates:string[];outlierDates:string[];finalTrendKg:number}[];
};
const fixture=JSON.parse(readFileSync(new URL('../../../tests/fixtures/weight-context.json',import.meta.url),'utf8')) as Fixture;

const day=(offset:number)=>new Date(Date.UTC(2026,7,11)+offset*86400000).toISOString().slice(0,10);
const series=(value:(index:number)=>number,context?:(index:number)=>WeightContextCode|undefined)=>
  Array.from({length:28},(_,index)=>({date:day(index),kg:value(index),context:context?.(index)??null}));

describe('shared weigh-in context contract',()=>{
  it('mirrors the fixture rules and policy the server also matches',()=>{
    expect(weightContextRules).toEqual(fixture.contexts);
    expect(weightSignalPolicy).toEqual(fixture.policy);
  });

  it('produces the same exclusions, outliers, and trend as the server for each parity case',()=>{
    for(const item of fixture.trendCases){
      const counted=countedWeighIns(item.weights).map(point=>point.date);
      const clean=cleanTrend(item.weights,item.today);
      expect(item.weights.map(point=>point.date).filter(date=>!counted.includes(date))).toEqual(item.excludedDates);
      expect(counted.filter(date=>!clean.some(point=>point.date===date))).toEqual(item.outlierDates);
      expect(clean.at(-1)?.kg).toBeCloseTo(item.finalTrendKg,9);
    }
  });
});

describe('what saving a weigh-in does to the trend',()=>{
  const weights=series(()=>80).map(point=>({...point,id:point.date,revision:1,deleted:false}));
  const today=day(28);

  it('follows the reason: a temporary one leaves the day out, any other waits for the spike to last',()=>{
    expect(trendOutcome(81.6,today,'poor_sleep',weights)).toBe('unless-confirmed');
    expect(trendOutcome(81.6,today,'genuine_change',weights)).toBe('until-confirmed');
    expect(trendOutcome(81.6,today,'',weights)).toBe('until-confirmed');
    expect(trendOutcome(80.4,today,'',weights)).toBe('counted');
  });

  it('counts a past reading the later weigh-ins already confirm, and never compares an edit with itself',()=>{
    const shifted=weights.map((point,index)=>({...point,kg:index<20?80:81.6}));
    expect(trendOutcome(81.6,day(20),'stress',shifted,day(20))).toBe('counted');
    expect(trendOutcome(81.6,day(20),'',shifted,day(20))).toBe('counted');
  });
});

describe('clean weight trend',()=>{
  it('keeps a spike out of the trend while the raw scale value stays in history',()=>{
    const weights=series(index=>index===24?82.5:80);
    expect([...outlierDates(weights,day(28))]).toEqual([day(24)]);
    expect(cleanTrend(weights,day(28)).at(-1)?.kg).toBe(80);
  });

  it('keeps a genuine level shift',()=>{
    const weights=series(index=>index<14?80:78.8);
    expect(outlierDates(weights,day(28)).size).toBe(0);
    expect(cleanTrend(weights,day(28)).at(-1)?.kg).toBeLessThan(79.2);
  });

  it('counts a marked day again once later weigh-ins confirm the level',()=>{
    const weights=series(index=>index<14?80:81.2,index=>index===14?'stress':undefined);
    expect(countedWeighIns(weights).some(point=>point.date===day(14))).toBe(true);
  });

  it('keeps a recent marked day out until later weigh-ins exist',()=>{
    const weights=series(index=>index===26?81.6:80,index=>index===26?'stress':undefined);
    expect(countedWeighIns(weights).some(point=>point.date===day(26))).toBe(false);
  });
  it('keeps historical outlier flags unchanged when later weeks are noisier',()=>{
    const offsetDate=(offset:number)=>new Date(Date.UTC(2024,0,1)+offset*86400000).toISOString().slice(0,10);
    const early=Array.from({length:30},(_,i)=>({date:offsetDate(i),kg:i===20?81.4:80,context:null}));
    const noisyLater=Array.from({length:30},(_,i)=>({date:offsetDate(365+i),kg:80+(i%2===0?1.2:-1.2),context:null}));
    const earlyOnly=cleanTrend(early,offsetDate(29));
    const withLater=cleanTrend([...early,...noisyLater],offsetDate(394));
    expect(earlyOnly.some(point=>point.date===offsetDate(20))).toBe(false);
    expect(withLater.some(point=>point.date===offsetDate(20))).toBe(false);
    expect(withLater.slice(0,earlyOnly.length)).toEqual(earlyOnly);
  });
});

describe('unusual weigh-in baseline',()=>{
  const weigh=(date:string,kg:number,context:WeightContextCode|null=null)=>({id:date,revision:1,deleted:false,date,kg,context});

  it('leaves unconfirmed marked bloating days out of the expected weight',()=>{
    // Four bloated mornings would otherwise set the expected weight to 82.5 kg and read a normal return as a drop.
    const weights=[
      weigh('2026-09-04',80),weigh('2026-09-05',80),
      weigh('2026-09-06',82.5,'bloating'),weigh('2026-09-07',82.5,'bloating'),
      weigh('2026-09-08',82.5,'bloating'),weigh('2026-09-09',82.5,'bloating'),
      weigh('2026-09-10',80),
    ];

    expect(unusualWeighIn('80','kg','2026-09-11',weights)).toBeNull();
    expect(unusualWeighIn('82','kg','2026-09-11',weights)?.direction).toBe('up');
  });

  it('ignores deleted weigh-ins and the record being edited',()=>{
    const weights=[weigh('2026-09-04',80),weigh('2026-09-06',80),weigh('2026-09-08',80),{...weigh('2026-09-09',90),deleted:true}];

    expect(unusualWeighIn('82','kg','2026-09-11',weights)?.expectedKg).toBe(80);
    expect(unusualWeighIn('82','kg','2026-09-11',weights,'2026-09-08')).toBeNull();
  });
});
