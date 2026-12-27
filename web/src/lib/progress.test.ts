import {describe,expect,it} from 'vitest';
import {interpolateWeightTrend,scaleLineRuns,progressPeriodOptions,progressRange,projectProgressWeightSummary,projectedProgressRange} from './progress';
import type {Mutation,ProgressWeightSummary,Weight} from '../types';

it('bridges filtered weigh-ins by calendar distance and leaves unbounded trends unknown',()=>{
  const series=[null,65,null,null,66,null].map((trendKg,index)=>({
    date:`2026-03-${[1,2,3,5,6,7][index].toString().padStart(2,'0')}`,scaleKg:70,trendKg
  }));
  expect(interpolateWeightTrend(series).map(point=>point.trendKg)).toEqual([null,65,65.25,65.75,66,null]);
  expect(series[2].trendKg).toBeNull();
  const pending=series.map(point=>({...point,trendKg:null}));
  expect(interpolateWeightTrend(pending)).toEqual(pending);
});

it('holds the trend through newest readings outside it, and no further than a trend still being calculated',()=>{
  const day=(date:number,trendKg:number|null,outsideTrend?:string)=>({date:`2026-03-0${date}`,scaleKg:70,trendKg,outsideTrend});
  const series=[day(1,null,'stress'),day(2,65),day(3,66),day(4,null,'poor_sleep'),day(5,null,'outlier'),day(6,null)];
  expect(interpolateWeightTrend(series).map(point=>point.trendKg)).toEqual([null,65,66,66,66,null]);
});

it('sets the scale line to and from a reading outside the trend apart from the rest',()=>{
  const series=['2026-03-01','2026-03-02','2026-03-03','2026-03-04','2026-03-05'].map((date,index)=>
    ({date,scaleKg:70,trendKg:index===2?null:70,...(index===2?{outsideTrend:'outlier'}:{})}));
  expect(scaleLineRuns(series).map(run=>[run.loose,...run.points.map(point=>point.date.slice(-1))]))
    .toEqual([[false,'1','2'],[true,'2','3','4'],[false,'4','5']]);
  expect(scaleLineRuns(series.slice(0,1))).toEqual([]);
});

describe('progress periods',()=>{
  it('keeps all five selectors aligned and defaults to the calendar month',()=>{
    expect(progressPeriodOptions.map(option=>option.label)).toEqual(['Last 7 days','Last month','Last 6 months','One year','All time']);
    expect(progressRange('month','2026-03-31')).toEqual({start:'2026-03-01',end:'2026-03-31'});
    expect(progressRange('week','2026-03-31')).toEqual({start:'2026-03-25',end:'2026-03-31'});
  });

  it('uses the profile-local end date and the earliest retained record for All',()=>{
    expect(progressRange('six-months','2026-03-31')).toEqual({start:'2025-10-01',end:'2026-03-31'});
    expect(progressRange('year','2026-03-31')).toEqual({start:'2025-04-01',end:'2026-03-31'});
    expect(progressRange('all','2026-03-31','1990-01-01')).toEqual({start:'2000-01-01',end:'2026-03-31'});
  });
});

describe('projectProgressWeightSummary',()=>{
  const range={start:'2026-03-01',end:'2026-03-31'};
  const baseSummary:ProgressWeightSummary={
    statistics:{
      count:2,
      averageKg:80,
      minimumKg:79.5,
      maximumKg:80.5,
      firstKg:79.5,
      latestKg:80.5,
      latestTrendKg:80.2,
      trendChangeKg:0.4
    },
    series:[
      {date:'2026-03-10',scaleKg:79.5,trendKg:80.0},
      {date:'2026-03-20',scaleKg:80.5,trendKg:80.2}
    ],
    editableWeighIns:[
      {id:'w2',date:'2026-03-20',kg:80.5,revision:1,deleted:false},
      {id:'w1',date:'2026-03-10',kg:79.5,revision:1,deleted:false}
    ]
  };

  it('returns base unchanged when queue is empty',()=>{
    expect(projectProgressWeightSummary(range,baseSummary,[])).toBe(baseSummary);
  });

  it('keeps the saved trend when only the day has rolled over',()=>{
    const rolled={start:'2026-03-12',end:'2026-04-01'};
    const projected=projectProgressWeightSummary(rolled,baseSummary,[])!;
    expect(projected.series).toEqual([{date:'2026-03-20',scaleKg:80.5,trendKg:80.2}]);
    expect(projected.editableWeighIns.map(weight=>weight.id)).toEqual(['w2']);
    expect(projected.statistics.trendPending).toBeUndefined();
    expect(projected.statistics.latestTrendKg).toBe(80.2);
    expect(projected.statistics).toMatchObject({count:1,averageKg:80.5,minimumKg:80.5,maximumKg:80.5,trendChangeKg:null});
  });

  it('keeps the trend figures when the newest reading left in the range is outside the trend',()=>{
    const summary:ProgressWeightSummary={...baseSummary,statistics:{...baseSummary.statistics,count:3},
      series:[...baseSummary.series,{date:'2026-03-25',scaleKg:82.4,trendKg:null,outsideTrend:'poor_sleep'}]};
    const rolled=projectProgressWeightSummary({start:'2026-03-09',end:'2026-03-25'},{...summary,series:[{date:'2026-03-08',scaleKg:79,trendKg:79},...summary.series],
      statistics:{...summary.statistics,count:4}},[])!;
    expect(rolled.statistics).toMatchObject({latestKg:82.4,latestTrendKg:80.2});
    expect(rolled.statistics.trendChangeKg).toBeCloseTo(.2);
  });

  it('marks a queued weigh-in outside the trend from its temporary reason, and clears the mark with the reason',()=>{
    const op=(context:string|null)=>({id:'op',kind:'weight',recordId:'w3',expectedRevision:0,delete:false,data:{date:'2026-03-25',kg:82.4,context}}) as Mutation;
    const newest=(context:string|null)=>projectProgressWeightSummary(range,baseSummary,[op(context)])!.series.at(-1);
    expect(newest('poor_sleep')).toEqual({date:'2026-03-25',scaleKg:82.4,trendKg:null,outsideTrend:'poor_sleep'});
    expect(newest('genuine_change')).toEqual({date:'2026-03-25',scaleKg:82.4,trendKg:null});
  });

  it('preserves acknowledged edits and deletions until the ranged summary refreshes',()=>{
    const acknowledged={...baseSummary.editableWeighIns[1],kg:78,revision:2};
    const edited=projectProgressWeightSummary(range,baseSummary,[],[acknowledged],1)!;
    expect(edited.series[0]).toEqual({date:acknowledged.date,scaleKg:78,trendKg:null});
    expect(edited.series[1].trendKg).toBeNull();
    const deleted=projectProgressWeightSummary(range,baseSummary,[],[{...acknowledged,deleted:true}],1)!;
    expect(deleted.series).toEqual([{date:'2026-03-20',scaleKg:80.5,trendKg:null}]);
    expect(projectProgressWeightSummary(range,baseSummary,[],[{...acknowledged,revision:0}],1)).toBe(baseSummary);
  });

  it('does not treat saved weigh-ins missing from the capped list as unsynced edits',()=>{
    // The server lists only the latest weigh-ins, so older saved ones are retained locally but absent from the list.
    const older:Weight={id:'w0',date:'2026-03-10',kg:79.5,revision:1,deleted:false};
    const capped:ProgressWeightSummary={...baseSummary,editableWeighIns:[baseSummary.editableWeighIns[0]]};
    const retained=[baseSummary.editableWeighIns[0],older];
    expect(projectProgressWeightSummary(range,capped,[],retained)).toBe(capped);
  });

  it('still flags a retained value that differs from the saved series',()=>{
    const capped:ProgressWeightSummary={...baseSummary,editableWeighIns:[baseSummary.editableWeighIns[0]]};
    const changed:Weight={id:'w0',date:'2026-03-10',kg:78,revision:2,deleted:false};
    const projected=projectProgressWeightSummary(range,capped,[],[baseSummary.editableWeighIns[0],changed],1)!;
    expect(projected.series[0]).toEqual({date:'2026-03-10',scaleKg:78,trendKg:null});
    expect(projected.statistics.trendPending).toBe(true);
  });

  it('keeps the server summary when older cached readings disagree or were omitted by sampling',()=>{
    const sampled={...baseSummary,statistics:{...baseSummary.statistics,count:500},editableWeighIns:[]};
    const stale={...baseSummary.editableWeighIns[1],kg:90};
    const omitted={...stale,id:'omitted',date:'2026-03-15',revision:19};
    expect(projectProgressWeightSummary(range,sampled,[],[stale,omitted],20)).toBe(sampled);
  });

  it('does not show sampled scale aggregates as exact after an edit or a range change',()=>{
    const sampled={...baseSummary,statistics:{...baseSummary.statistics,count:500}};
    const changed={...baseSummary.editableWeighIns[1],revision:21,kg:78};
    const edited=projectProgressWeightSummary(range,sampled,[],[changed],20)!;
    expect(edited.statistics).toMatchObject({count:null,averageKg:null,minimumKg:null,maximumKg:null,trendPending:true});
    const rolled=projectProgressWeightSummary({start:'2026-03-12',end:'2026-04-01'},sampled,[])!;
    expect(rolled.statistics).toMatchObject({count:null,averageKg:null,latestTrendKg:80.2,trendChangeKg:null});
  });

  it('merges queued additions and marks trend pending',()=>{
    const addOp:Mutation={
      id:'m-add',
      kind:'weight',
      recordId:'w3',
      expectedRevision:0,
      delete:false,
      data:{date:'2026-03-25',kg:81}
    };
    const projected=projectProgressWeightSummary(range,baseSummary,[addOp])!;
    expect(projected).toBeDefined();
    expect(projected.statistics.count).toBe(3);
    expect(projected.statistics.latestKg).toBe(81);
    expect(projected.statistics.averageKg).toBeCloseTo((79.5+80.5+81)/3);
    expect(projected.statistics.maximumKg).toBe(81);
    expect(projected.statistics.trendPending).toBe(true);
    expect(projected.statistics.latestTrendKg).toBeNull();
    expect(projected.series).toHaveLength(3);
    expect(projected.series[2]).toEqual({date:'2026-03-25',scaleKg:81,trendKg:null});
    expect(projected.editableWeighIns[0].id).toBe('w3');
  });

  it('merges queued edits and recalculates extrema',()=>{
    const editOp:Mutation={
      id:'m-edit',
      kind:'weight',
      recordId:'w1',
      expectedRevision:1,
      delete:false,
      data:{date:'2026-03-10',kg:78}
    };
    const projected=projectProgressWeightSummary(range,baseSummary,[editOp])!;
    expect(projected.statistics.minimumKg).toBe(78);
    expect(projected.statistics.firstKg).toBe(78);
    expect(projected.statistics.trendPending).toBe(true);
    expect(projected.series[0].scaleKg).toBe(78);
  });

  it('merges queued moves and updates the series date',()=>{
    const moveOp:Mutation={
      id:'m-move',
      kind:'weight',
      recordId:'w2',
      expectedRevision:1,
      delete:false,
      data:{date:'2026-03-22',kg:80.5}
    };
    const projected=projectProgressWeightSummary(range,baseSummary,[moveOp])!;
    expect(projected.series.map(p=>p.date)).toEqual(['2026-03-10','2026-03-22']);
    expect(projected.editableWeighIns[0].date).toBe('2026-03-22');
  });

  it('merges queued deletions and removes items from series and editable list',()=>{
    const delOp:Mutation={
      id:'m-del',
      kind:'weight',
      recordId:'w2',
      expectedRevision:1,
      delete:true,
      data:{}
    };
    const projected=projectProgressWeightSummary(range,baseSummary,[delOp])!;
    expect(projected.statistics.count).toBe(1);
    expect(projected.statistics.averageKg).toBe(79.5);
    expect(projected.series).toHaveLength(1);
    expect(projected.series[0].date).toBe('2026-03-10');
    expect(projected.editableWeighIns).toHaveLength(1);
    expect(projected.editableWeighIns[0].id).toBe('w1');
  });

  it('synthesizes a summary when base is missing but retained weights exist',()=>{
    const retainedWeights:Weight[]=[
      {id:'rw1',date:'2026-03-05',kg:79,revision:1,deleted:false},
      {id:'rw2',date:'2026-03-15',kg:80,revision:1,deleted:false},
      {id:'rw3',date:'2026-02-15',kg:75,revision:1,deleted:false} // out of range
    ];
    const projected=projectProgressWeightSummary(range,undefined,[],retainedWeights)!;
    expect(projected).toBeDefined();
    expect(projected.historyUnavailable).toBe(true);
    expect(projected.statistics.count).toBe(2);
    expect(projected.statistics.averageKg).toBe(79.5);
    expect(projected.statistics.trendPending).toBe(true);
    expect(projected.series).toHaveLength(2);
  });

  it('returns undefined when base is missing and no retained weights exist',()=>{
    expect(projectProgressWeightSummary(range,undefined,[])).toBeUndefined();
  });
});

it('preserves cached All history and advances the profile-local day',()=>{
  const weights:Weight[]=[{id:'w',date:'2026-03-10',kg:80,revision:1,deleted:false}];
  const cached={start:'2025-01-01',end:'2026-03-31'};
  expect(projectedProgressRange('all','2026-04-01',cached,weights,[])).toEqual({start:'2025-01-01',end:'2026-04-01'});
  expect(projectedProgressRange('all','2026-04-01',undefined,weights,[]).start).toBe('2026-03-10');
  expect(projectedProgressRange('week','2026-04-01',cached,weights,[]).start).toBe('2026-03-26');
});

it('invalidates downstream trends after edits and restores them after Undo',()=>{
  const weight:Weight={id:'w',date:'2026-03-10',kg:80,revision:1,deleted:false};
  const base:ProgressWeightSummary={statistics:{count:2,averageKg:80,minimumKg:80,maximumKg:80,firstKg:80,latestKg:80,latestTrendKg:80,trendChangeKg:0},series:[{date:'2026-03-10',scaleKg:80,trendKg:80},{date:'2026-03-20',scaleKg:80,trendKg:80}],editableWeighIns:[weight]};
  const range={start:'2026-03-01',end:'2026-03-31'};
  const op:Mutation={id:'m',kind:'weight',recordId:'w',expectedRevision:1,delete:false,data:{date:weight.date,kg:81}};
  const edited=projectProgressWeightSummary(range,base,[op])!;
  expect(edited.series.every(point=>point.trendKg===null)).toBe(true);
  expect(projectProgressWeightSummary(range,base,[])).toBe(base);
  const deleted=projectProgressWeightSummary(range,base,[{...op,delete:true}])!;
  expect(deleted.series).toEqual([{date:'2026-03-20',scaleKg:80,trendKg:null}]);
  const offline=projectProgressWeightSummary(range,undefined,[op],[weight])!;
  expect(offline.series).toEqual([{date:'2026-03-10',scaleKg:81,trendKg:null}]);
});

it('removes an older scale point when it moves outside the editable window',()=>{
  const range={start:'2026-01-01',end:'2026-03-31'};
  const base:ProgressWeightSummary={
    statistics:{count:1,averageKg:80,minimumKg:80,maximumKg:80,firstKg:80,latestKg:80,latestTrendKg:80,trendChangeKg:null},
    series:[{date:'2026-01-01',scaleKg:80,trendKg:80}],editableWeighIns:[]
  };
  const op:Mutation={id:'move',kind:'weight_move',recordId:'older',expectedRevision:1,delete:false,
    data:{sourceDate:'2026-01-01',date:'2026-01-02',kg:81}};
  expect(projectProgressWeightSummary(range,base,[op])?.series).toEqual([{date:'2026-01-02',scaleKg:81,trendKg:null}]);
});

it('projects an occupied-date atomic move into one retained weigh-in',()=>{
  const weights:Weight[]=[{id:'a',date:'2026-03-01',kg:80,revision:1,deleted:false},{id:'b',date:'2026-03-02',kg:81,revision:2,deleted:false}];
  const op:Mutation={id:'move',kind:'weight_move',recordId:'a',expectedRevision:1,delete:false,data:{date:'2026-03-02',kg:82,destinationId:'b',destinationRevision:2}};
  const result=projectProgressWeightSummary({start:'2026-03-01',end:'2026-03-31'},undefined,[op],weights);
  expect(result?.editableWeighIns).toHaveLength(1);expect(result?.editableWeighIns[0]).toMatchObject({id:'b',kg:82});expect(result?.statistics.trendPending).toBe(true);
});

it('carries the closest earlier weigh-in across range narrowing, offline synthesis, and edits',()=>{
  const range={start:'2026-03-10',end:'2026-03-20'};
  const base:ProgressWeightSummary={
    statistics:{count:2,averageKg:80,minimumKg:79.5,maximumKg:80.5,firstKg:79.5,latestKg:80.5,latestTrendKg:80.2,trendChangeKg:0.4},
    series:[{date:'2026-03-10',scaleKg:79.5,trendKg:80.0},{date:'2026-03-20',scaleKg:80.5,trendKg:80.2}],
    editableWeighIns:[{id:'w2',date:'2026-03-20',kg:80.5,revision:1,deleted:false},{id:'w1',date:'2026-03-10',kg:79.5,revision:1,deleted:false}],
    previous:{date:'2026-03-08',scaleKg:79.2,trendKg:null},
  };
  const narrowed=projectProgressWeightSummary({start:'2026-03-15',end:'2026-03-20'},base,[])!;
  expect(narrowed.previous).toEqual({date:'2026-03-10',scaleKg:79.5,trendKg:80.0});
  const edited=projectProgressWeightSummary(range,base,[{id:'m1',kind:'weight',recordId:'w2',expectedRevision:1,delete:false,data:{date:'2026-03-20',kg:80.8}}])!;
  expect(edited.previous).toEqual({date:'2026-03-08',scaleKg:79.2,trendKg:null});
  const deletedPrior=projectProgressWeightSummary(range,base,[{id:'m2',kind:'weight',recordId:'w0',expectedRevision:1,delete:true,data:{date:'2026-03-08'}}])!;
  expect(deletedPrior.previous).toBeNull();
  const offline=projectProgressWeightSummary(range,undefined,[],[
    {id:'p1',date:'2026-03-05',kg:78.9,revision:1,deleted:false},
    {id:'p2',date:'2026-03-09',kg:79.4,revision:1,deleted:false},
    {id:'p3',date:'2026-03-10',kg:79.5,revision:1,deleted:false},
  ])!;
  expect(offline.previous).toEqual({date:'2026-03-09',scaleKg:79.4,trendKg:null});
});
