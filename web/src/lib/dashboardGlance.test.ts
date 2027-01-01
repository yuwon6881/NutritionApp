import {describe,expect,it} from 'vitest';
import type {GoalProgress,ProgressWeightPoint} from '../types';
import {goalGlance,goalLine,sparkline,stepBars,targetLine,trendLine,weekBars,wholePercent} from './dashboardGlance';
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
    const [missing,unknown]=weekBars([day('2026-11-02',null,2000,'missing'),day('2026-11-03',null,null,'unknown')]);
    expect(missing).toMatchObject({status:'missing',height:0});
    expect(missing.target).toBeCloseTo(1/1.2);
    expect(unknown).toMatchObject({status:'unknown',height:0,target:null});
  });
  it('draws nothing out of scale when the week holds neither food nor targets',()=>{
    expect(weekBars([day('2026-11-02',null,null,'unknown')])).toEqual([{date:'2026-11-02',status:'unknown',height:0,target:null}]);
  });
});

describe('the target as one line over the columns',()=>{
  const line=(...targets:(number|null)[])=>targetLine(targets.map(target=>({target})));
  it('runs level across the week while the target stays the same',()=>{
    expect(line(.5,.5,.5)).toBe('M0 50 H1 V50 H2 V50 H3');
  });
  it('steps between the two days where the target changed, without a break',()=>{
    expect(line(.75,.75,.5,.5)).toBe('M0 25 H1 V25 H2 V50 H3 V50 H4');
    // Up and down in one week, and on the first and the last day.
    expect(line(.5,.75,.25)).toBe('M0 50 H1 V25 H2 V75 H3');
  });
  it('leaves a day without a target out and never joins across it',()=>{
    expect(line(.75,null,.5)).toBe('M0 25 H1 M2 50 H3');
    expect(line(null,.5)).toBe('M1 50 H2');
    expect(line(.5,null)).toBe('M0 50 H1');
  });
  it('draws no line without any target, as while the columns wait',()=>{
    expect(line(null,null)).toBe('');
    expect(targetLine([{},{}])).toBe('');
  });
});

describe('steps as seven columns',()=>{
  it('draws the average as the line across the days, on their scale',()=>{
    const bars=stepBars([{date:'2026-11-02',count:4000},{date:'2026-11-03',count:null},{date:'2026-11-04',count:8000}],6000);
    expect(bars.map(bar=>bar.height)).toEqual([.5,0,1]);
    expect(bars.map(bar=>bar.status)).toEqual(['known','missing','known']);
    expect(bars.map(bar=>bar.target)).toEqual([.75,.75,.75]);
  });
  it('has no line while there is no average to draw',()=>{
    expect(stepBars([{date:'2026-11-04',count:0}],null)).toEqual([{date:'2026-11-04',status:'known',height:0,target:null}]);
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
  it('says what is held or over',()=>{
    const holding=(extra:Partial<GoalProgress>)=>goalLine(goal({mode:'open',goal:'maintain',targetWeight:70,...extra}),defaultUnits);
    expect(holding({})).toEqual({text:'Maintaining 70 kg',percent:null});
    expect(holding({trendWeight:70.4}).text).toBe('Maintaining 70 kg, in range');
    expect(holding({trendWeight:71.5,mode:'duration',percent:40,phaseEnd:`${new Date().getFullYear()}-03-05`})).toEqual({text:'Maintaining 70 kg, 0.8 kg above range, phase ends Mar 5',percent:null});
    expect(goalLine(goal({mode:'ongoing',goal:'bulk'}),defaultUnits)).toEqual({text:'Ongoing phase',percent:null});
    expect(goalLine(goal({scaleReached:true,remaining:0,percent:99}),defaultUnits)).toEqual({text:'Goal reached',percent:100});
    expect(goalLine(goal({complete:true}),defaultUnits)).toEqual({text:'Goal reached',percent:100});
    expect(goalLine(goal({mode:'duration',goal:'maintain',durationReached:true}),defaultUnits).text).toBe('Maintenance finished');
  });
  it('says what a goal at its target still waits for',()=>{
    const there=goal({remaining:0,percent:99.9,startWeight:84,targetWeight:78,weighInsToConfirm:1});
    expect(goalLine(there,defaultUnits)).toEqual({text:'At target, 1 more weigh-in to confirm',percent:99.9});
    expect(goalGlance({...there,weighInsToConfirm:2},defaultUnits,{current:'2026-01-29'})).toMatchObject({figure:'At target',unit:'',percent:99.9,facts:[{label:'To confirm',value:'2 weigh-ins'}]});
  });
  it('goes on counting while the goal is judged by a trend that is not there yet',()=>{
    const waiting=goal({scaleReached:true,remaining:1.7,percent:71});
    expect(goalLine(waiting,defaultUnits,'trend')).toEqual({text:'1.7 kg to goal',percent:71});
    expect(goalLine({...waiting,awaitingTrend:true},defaultUnits).text).toBe('1.7 kg to goal');
  });
  it('rounds down, so only a finished goal reads as 100%',()=>{
    expect(wholePercent(99.9)).toBe('99%');
    expect(wholePercent(100)).toBe('100%');
  });
});

describe('any measurement as a line',()=>{
  it('spreads readings by date and never exaggerates a small change',()=>{
    expect(sparkline([{date:'2026-11-01',value:84},{date:'2026-11-11',value:82},{date:'2026-12-01',value:82}],1)).toEqual([{x:0,y:0},{x:100/3,y:100},{x:100,y:100}]);
    expect(sparkline([{date:'2026-11-01',value:84},{date:'2026-12-01',value:83.8}],1).map(point=>Math.round(point.y))).toEqual([40,60]);
    expect(sparkline([{date:'2026-11-01',value:84}],1)).toEqual([]);
  });
});

describe('the goal as a card',()=>{
  const goal=(extra:Partial<GoalProgress>):GoalProgress=>({mode:'weight',goal:'lose',percent:null,complete:false,estimatedFinish:null,phaseEnd:null,trendWeight:null,weeklyChange:null,explanation:'',...extra});
  const year=new Date().getFullYear();
  const now={current:`${year}-02-01`};
  it('leads with what is left, between both ends, with the pace and the finish',()=>{
    expect(goalGlance(goal({remaining:3.5,percent:46.2,startWeight:84.6,targetWeight:78,weeklyChange:-.4,optimisticFinish:`${year}-02-15`}),defaultUnits,now)).toEqual({
      figure:'3.5',unit:'kg to go',percent:46.2,ends:['Start 84.6 kg','Target 78 kg'],
      facts:[{label:'Per week',value:'−0.4 kg'},{label:'Best-case finish',value:'Feb 15'}],
    });
  });
  it('tells what came of a goal that is over, over a full bar and without a finish',()=>{
    const reached=goal({trendReached:true,remaining:0,percent:100,startWeight:84,trendWeight:77.8,targetWeight:78,reachedOn:`${year}-01-30`,optimisticFinish:`${year}-02-15`});
    expect(goalGlance(reached,defaultUnits,{...now,phaseStart:`${year-1}-11-14`})).toEqual({
      figure:'Goal reached',unit:'',percent:100,ends:['Start 84 kg','Target 78 kg'],facts:[{label:'Since start',value:'−6.2 kg'},{label:'Length',value:'11 weeks'}],
    });
    // Once completed, its length stops at that day.
    expect(goalGlance({...reached,complete:true},defaultUnits,{...now,phaseStart:`${year}-01-20`,endedOn:`${year}-01-29`}).facts.at(-1)).toEqual({label:'Length',value:'9 days'});
    expect(goalGlance({...reached,startWeight:null},defaultUnits,now).facts).toEqual([]);
  });
  it('names the trend a goal still waits for once the scale is there',()=>{
    const waiting=goal({scaleReached:true,awaitingTrend:true,remaining:1.7,percent:71,startWeight:84,trendWeight:79.7,scaleWeight:77.8,targetWeight:78});
    expect(goalGlance(waiting,defaultUnits,{...now,metric:'trend'})).toMatchObject({figure:'1.7',unit:'kg to go',percent:71,facts:[{label:'Trend weight',value:'79.7 kg'}]});
  });
  it('counts down a timed phase, with what changed since it started and the planned pace',()=>{
    const phase=goal({mode:'duration',goal:'gain',phaseEnd:`${year}-03-05`,percent:60,startWeight:80,trendWeight:81.1});
    expect(goalGlance(phase,defaultUnits,{current:`${year}-02-20`,phaseStart:`${year}-01-08`,weeklyPaceKg:.2})).toEqual({
      figure:'13',unit:'days left',percent:60,ends:['Started Jan 8','Ends Mar 5'],
      facts:[{label:'Since start',value:'+1.1 kg'},{label:'Planned pace',value:'+0.2 kg a week'}],
    });
    // The change follows the weight the account measures its goal by, as on the Coach page, and stays out without one.
    const both={...phase,scaleWeight:82},at={current:`${year}-02-20`};
    expect(goalGlance(both,defaultUnits,{...at,metric:'scale'}).facts).toEqual([{label:'Since start',value:'+2 kg'}]);
    expect(goalGlance(both,defaultUnits,{...at,metric:'trend'}).facts).toEqual([{label:'Since start',value:'+1.1 kg'}]);
    expect(goalGlance({...phase,trendWeight:null},defaultUnits,at).facts).toEqual([]);
    expect(goalGlance({...phase,startWeight:null},defaultUnits,{current:`${year}-03-04`})).toMatchObject({figure:'1',unit:'day left',facts:[]});
    expect(goalGlance({...phase,durationReached:true},defaultUnits,{current:`${year}-03-20`,phaseStart:`${year}-01-08`})).toMatchObject({figure:'Bulking finished',unit:'',percent:100,ends:['Started Jan 8','Ended Mar 5'],facts:[{label:'Since start',value:'+1.1 kg'},{label:'Length',value:'8 weeks'}]});
  });
  it('shows a held weight inside its range, whether or not the phase ends',()=>{
    const hold=goal({mode:'open',goal:'maintain',targetWeight:70,trendWeight:70.4});
    expect(goalGlance(hold,defaultUnits,now)).toEqual({
      figure:'70',unit:'kg to hold',percent:null,ends:null,
      range:{position:expect.closeTo(.647,2),out:false,low:'69.3 kg',high:'70.7 kg',label:'In range'},
      facts:[{label:'Trend weight',value:'70.4 kg'}],
    });
    expect(goalGlance({...hold,mode:'duration',percent:40,phaseEnd:`${year}-03-05`,trendWeight:67.5},defaultUnits,now)).toMatchObject({
      figure:'70',percent:null,range:{position:0,out:true,label:'1.8 kg below range'},
      facts:[{label:'Trend weight',value:'67.5 kg'},{label:'Phase ends',value:'Mar 5'}],
    });
    expect(goalGlance({...hold,trendWeight:null},defaultUnits,now)).toMatchObject({range:{position:null,label:'No weigh-ins yet'},facts:[]});
    expect(goalGlance(goal({mode:'open',goal:'gain'}),defaultUnits,now)).toMatchObject({figure:'Ongoing phase',unit:'',facts:[]});
  });
});
