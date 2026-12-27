import {describe,expect,it} from 'vitest';
import type {GoalProgress,ProgressWeightPoint} from '../types';
import {goalLine,trendLine,weekBars,wholePercent} from './dashboardGlance';
import {defaultUnits} from './units';
import type {WeekDay} from './weekNutrition';

const day=(date:string,calories:number|null,target:number|null,status:WeekDay['status']='known'):WeekDay=>({
  date,status,
  intake:{calories,protein:null,carbs:null,fat:null},
  target:{calories:target,protein:null,carbs:null,fat:null},
});

describe('the week as seven columns',()=>{
  it('puts intake and target on one scale, with room above the target',()=>{
    const [under,over]=weekBars([day('2026-11-02',1000,2000),day('2026-11-03',2400,2000)]);
    expect(under.height).toBeCloseTo(1000/2400);
    expect(under.target).toBeCloseTo(2000/2400);
    expect(over.height).toBe(1);
    expect(over.target).toBeLessThan(over.height);
  });
  it('keeps an unlogged day empty and marked, never as a guessed amount',()=>{
    const [missing,future]=weekBars([day('2026-11-02',null,2000,'missing'),day('2026-11-03',null,null,'future')]);
    expect(missing).toMatchObject({status:'missing',height:0});
    expect(missing.target).toBeCloseTo(1/1.2);
    expect(future).toMatchObject({status:'future',height:0,target:null});
  });
  it('draws nothing out of scale when the week holds neither food nor targets',()=>{
    expect(weekBars([day('2026-11-02',null,null,'future')])).toEqual([{date:'2026-11-02',status:'future',height:0,target:null}]);
  });
});

describe('the trend as a line',()=>{
  const point=(date:string,trendKg:number|null):ProgressWeightPoint=>({date,scaleKg:80,trendKg});
  it('runs by date from edge to edge, heavier days higher',()=>{
    const line=trendLine([point('2026-11-01',82),point('2026-11-02',81),point('2026-11-05',78)]);
    expect(line.at(0)).toEqual({x:0,y:0});
    expect(line.at(-1)).toEqual({x:100,y:100});
    expect(line.find(item=>item.x===25)?.y).toBeCloseTo(25);
  });
  it('shows a weight that barely moved as steady',()=>{
    const line=trendLine([point('2026-11-01',80),point('2026-11-02',80.1)]);
    expect(line[0].y).toBeCloseTo(55);
    expect(line[1].y).toBeCloseTo(45);
  });
  it('waits for two days with a trend',()=>{
    expect(trendLine([])).toEqual([]);
    expect(trendLine([point('2026-11-01',80)])).toEqual([]);
  });
});

describe('the goal in one line',()=>{
  const goal=(extra:Partial<GoalProgress>):GoalProgress=>({mode:'weight',goal:'cut',percent:null,complete:false,estimatedFinish:null,phaseEnd:null,trendWeight:null,weeklyChange:null,explanation:'',...extra});
  it('says how much is left',()=>{
    expect(goalLine(goal({remaining:3.25,percent:41.7}),defaultUnits)).toEqual({text:'3.3 kg to goal',percent:41.7});
    expect(goalLine(goal({remaining:10,percent:5}),{...defaultUnits,weight:'lb'}).text).toBe('22 lb to goal');
    expect(goalLine(goal({targetWeight:70}),defaultUnits)).toEqual({text:'Goal 70 kg',percent:null});
  });
  it('says when a phase ends, with the year only when it is another one',()=>{
    const year=new Date().getFullYear();
    expect(goalLine(goal({mode:'duration',phaseEnd:`${year}-03-05`,percent:60}),defaultUnits)).toEqual({text:'Phase ends Mar 5',percent:60});
    expect(goalLine(goal({mode:'duration',phaseEnd:`${year+1}-03-05`,percent:60}),defaultUnits).text).toContain(String(year+1));
  });
  it('says what is held, reached or complete',()=>{
    expect(goalLine(goal({mode:'ongoing',goal:'maintain',targetWeight:70}),defaultUnits)).toEqual({text:'Maintaining 70 kg',percent:null});
    expect(goalLine(goal({mode:'ongoing',goal:'bulk'}),defaultUnits)).toEqual({text:'Ongoing phase',percent:null});
    expect(goalLine(goal({scaleReached:true,remaining:0,percent:99}),defaultUnits)).toEqual({text:'Goal reached',percent:100});
    expect(goalLine(goal({complete:true}),defaultUnits)).toEqual({text:'Goal complete',percent:100});
  });
  it('rounds down, so only a finished goal reads as 100%',()=>{
    expect(wholePercent(99.9)).toBe('99%');
    expect(wholePercent(100)).toBe('100%');
  });
});
