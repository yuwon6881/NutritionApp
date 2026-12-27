import type {Mutation, ProgressPeriod, ProgressWeightPoint, ProgressWeightStatistics, ProgressWeightSummary, Weight} from '../types';
import {shiftDate} from './energyBalance';
import {weightContextRule} from './weightContext';

/**
 * The trend as the chart draws it, without adding filtered scale readings to it: a straight line between known
 * points, then the last known value held through newer readings left outside the trend. A trend still being
 * calculated stays unknown.
 */
export function interpolateWeightTrend(series:readonly ProgressWeightPoint[]):ProgressWeightPoint[]{
  const plotted=[...series];
  let previous:ProgressWeightPoint|undefined;
  let previousIndex=0;
  for(const [index,point] of series.entries()){
    if(point.trendKg===null)continue;
    if(previous?.trendKg!=null&&index>previousIndex+1){
      const from=Date.parse(previous.date);
      const span=Date.parse(point.date)-from;
      for(let gap=previousIndex+1;gap<index;gap++){
        const fraction=(Date.parse(series[gap].date)-from)/span;
        plotted[gap]={...series[gap],trendKg:previous.trendKg+fraction*(point.trendKg-previous.trendKg)};
      }
    }
    previous=point;
    previousIndex=index;
  }
  if(previous)for(let held=previousIndex+1;held<series.length&&series[held].outsideTrend;held++)
    plotted[held]={...series[held],trendKg:previous.trendKg};
  return plotted;
}
export const progressPeriodOptions:readonly {value:ProgressPeriod;label:string}[]=[
  {value:'week',label:'Last 7 days'},
  {value:'month',label:'Last month'},
  {value:'six-months',label:'Last 6 months'},
  {value:'year',label:'One year'},
  {value:'all',label:'All time'},
];

/** A saved temporary context keeps a day outside the trend before the server says so. */
const outsideTrend=(context:Weight['context'])=>weightContextRule(context)?.temporary?{outsideTrend:context}:{};

/**
 * The scale line in drawing order: solid runs between readings the trend counts, and loose runs to and from
 * readings outside it, so a one-off spike reads as set apart without breaking the line.
 */
export function scaleLineRuns(series:readonly ProgressWeightPoint[]):{loose:boolean;points:ProgressWeightPoint[]}[]{
  const runs:{loose:boolean;points:ProgressWeightPoint[]}[]=[];
  for(let index=1;index<series.length;index++){
    const [from,to]=[series[index-1],series[index]];
    const loose=Boolean(from.outsideTrend||to.outsideTrend);
    const run=runs.at(-1);
    if(run?.loose===loose)run.points.push(to);
    else runs.push({loose,points:[from,to]});
  }
  return runs;
}

function calendarShift(date:string,months:number){
  const source=new Date(`${date}T00:00:00Z`);
  const day=source.getUTCDate();
  const shifted=new Date(Date.UTC(source.getUTCFullYear(),source.getUTCMonth()+months,1));
  const last=new Date(Date.UTC(shifted.getUTCFullYear(),shifted.getUTCMonth()+1,0)).getUTCDate();
  shifted.setUTCDate(Math.min(day,last));
  return shifted.toISOString().slice(0,10);
}

export function progressRange(period:ProgressPeriod,today:string,earliest?:string){
  const start=period==='week'?shiftDate(today,-6)
    :period==='month'?shiftDate(calendarShift(today,-1),1)
    :period==='six-months'?shiftDate(calendarShift(today,-6),1)
    :period==='year'?shiftDate(calendarShift(today,-12),1)
    :earliest??today;
  return {start:start<'2000-01-01'?'2000-01-01':start,end:today};
}

export function progressPeriodLabel(period:ProgressPeriod){
  return progressPeriodOptions.find(option=>option.value===period)?.label??'Last month';
}

export function projectedProgressRange(
  period: ProgressPeriod,
  localToday: string,
  cached: {start: string; end: string} | undefined,
  weights: readonly Weight[],
  queue: readonly Mutation[]
) {
  const dates = [cached?.start, ...weights.filter(w => !w.deleted).map(w => w.date),
    ...queue.filter(op => (op.kind === 'weight'||op.kind==='weight_move') && !op.delete).map(op => (op.data as Partial<Weight>).date)]
    .filter((date): date is string => typeof date === 'string' && date <= localToday);
  const earliest = dates.sort()[0];
  return progressRange(period, localToday, earliest);
}

function weightStatistics(series:readonly ProgressWeightPoint[],complete:boolean,trendPending?:boolean):ProgressWeightStatistics {
  const values=series.map(point=>point.scaleKg);
  const first=series[0];
  const last=series.at(-1);
  // Readings outside the trend do not make it unknown: the figures come from the days that have one, as on the server.
  const trends=trendPending?[]:series.flatMap(point=>point.trendKg===null?[]:[point.trendKg]);
  return {
    count:complete?values.length:null,
    averageKg:complete&&values.length?values.reduce((sum,kg)=>sum+kg,0)/values.length:null,
    minimumKg:complete&&values.length?Math.min(...values):null,
    maximumKg:complete&&values.length?Math.max(...values):null,
    firstKg:complete?first?.scaleKg??null:null,
    latestKg:complete?last?.scaleKg??null:null,
    latestTrendKg:trends.at(-1)??null,
    trendChangeKg:complete&&trends.length>1?trends.at(-1)!-trends[0]:null,
    trendPending
  };
}

/** Pure projection helper that merges queued weigh-in additions, edits, moves, and deletions
 *  into the selected period's recorded-weight series and editable list. */
export function projectProgressWeightSummary(
  range: { start: string; end: string },
  base: ProgressWeightSummary | undefined,
  queue: readonly Mutation[],
  retainedWeights?: readonly Weight[],
  summaryRevision?: number
): ProgressWeightSummary | undefined {
  const weightMutations:Mutation[]=queue.flatMap(op=>{
    if(op.kind==='weight')return [op];
    if(op.kind!=='weight_move')return [];
    const data=op.data as {sourceDate?:string;destinationId?:string;destinationRevision?:number};
    if(!data.destinationId||data.destinationId===op.recordId)return [{...op,kind:'weight' as const}];
    const sourceDate=retainedWeights?.find(weight=>weight.id===op.recordId)?.date
      ??base?.editableWeighIns.find(weight=>weight.id===op.recordId)?.date??data.sourceDate;
    return [{...op,kind:'weight' as const,delete:true,data:{...(op.data as object),date:sourceDate}},
      {...op,kind:'weight' as const,recordId:data.destinationId,expectedRevision:data.destinationRevision??0,delete:false}];
  });

  if (!base) {
    const localWeights = new Map((retainedWeights ?? []).map(weight => [weight.id, weight]));
    for (const op of weightMutations) {
      const existing = localWeights.get(op.recordId);
      if (op.delete) localWeights.delete(op.recordId);
      else {
        const data = op.data as Partial<Weight>;
        const date = data.date ?? existing?.date;
        const kg = data.kg ?? existing?.kg;
        if (date && kg !== undefined) localWeights.set(op.recordId, {...existing, ...data, id:op.recordId, date, kg, revision:op.expectedRevision, deleted:false});
      }
    }
    const periodWeights = [...localWeights.values()]
      .filter(w => !w.deleted && w.date >= range.start && w.date <= range.end)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (periodWeights.length === 0) return undefined;

    const series: ProgressWeightPoint[] = periodWeights.map(w => ({
      date: w.date,
      scaleKg: w.kg,
      trendKg: null,
      ...outsideTrend(w.context)
    }));
    const priorWeight = [...localWeights.values()]
      .filter(w => !w.deleted && w.date < range.start)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    const previous: ProgressWeightPoint | null = priorWeight ? { date: priorWeight.date, scaleKg: priorWeight.kg, trendKg: null } : null;
    const editableWeighIns = [...periodWeights].reverse().slice(0, 50);
    return {
      statistics: weightStatistics(series,true,true),
      series,
      editableWeighIns,
      previous,
      historyUnavailable: true
    };
  }

  const editableMap = new Map<string, Weight>(base.editableWeighIns.map(w => [w.id, { ...w }]));
  const seriesMap = new Map<string, Omit<ProgressWeightPoint,'date'>>(base.series.map(({date,...point}) => [date, point]));
  if (base.previous && !seriesMap.has(base.previous.date)) {
    seriesMap.set(base.previous.date, { scaleKg: base.previous.scaleKg, trendKg: base.previous.trendKg });
  }
  const complete=base.statistics.count===base.series.length&&!base.historyUnavailable;
  const inRange=(date:string)=>date>=range.start&&date<=range.end;
  let affectedFrom: string | undefined;
  const invalidateFrom = (date: string | undefined) => {
    if (date && date <= range.end && (!affectedFrom || date < affectedFrom)) affectedFrom = date;
  };

  // Only acknowledgements newer than this summary can bridge the gap after the queue drains.
  // Older rows may be absent because the series was sampled or the editable list was capped.
  const newer=(retainedWeights??[]).filter(row=>row.revision>(summaryRevision??Infinity));
  newer.sort((left,right)=>left.revision-right.revision||Number(right.deleted)-Number(left.deleted));
  for(const row of newer){
    const existing=editableMap.get(row.id);
    if(row.deleted||existing&&existing.date!==row.date){
      const oldDate=existing?.date??row.date;
      seriesMap.delete(oldDate);
      editableMap.delete(row.id);
      invalidateFrom(oldDate);
    }
    if(!row.deleted&&row.date<=range.end){
      seriesMap.set(row.date,{scaleKg:row.kg,trendKg:null,...outsideTrend(row.context)});
      editableMap.set(row.id,row);
      invalidateFrom(row.date);
    }
  }

  for (const op of weightMutations) {
    const data = op.data as Partial<Weight>&{sourceDate?:string};
    if (op.delete) {
      const existing = editableMap.get(op.recordId);
      const targetDate = data.date ?? existing?.date;
      invalidateFrom(targetDate);
      if (targetDate) seriesMap.delete(targetDate);
      editableMap.delete(op.recordId);
    } else {
      const existing = editableMap.get(op.recordId);
      const previousDate=existing?.date??data.sourceDate;
      if (previousDate && data.date && previousDate !== data.date) {
        invalidateFrom(previousDate);
        seriesMap.delete(previousDate);
      }
      const targetDate = data.date ?? existing?.date;
      const targetKg = data.kg ?? existing?.kg;
      if (targetDate && targetKg != null) {
        invalidateFrom(targetDate);
        const context = 'context' in data ? data.context ?? null : existing?.context ?? null;
        seriesMap.set(targetDate, {scaleKg: targetKg, trendKg: seriesMap.get(targetDate)?.trendKg ?? null, ...outsideTrend(context)});
        editableMap.set(op.recordId, {
          id: op.recordId,
          date: targetDate,
          kg: targetKg,
          context,
          revision: op.expectedRevision,
          deleted: false
        });
      }
    }
  }

  if (!affectedFrom) {
    if (base.series.every(point=>inRange(point.date))) return base;
    // A range change keeps the saved trends at retained dates, but a sample cannot supply exact aggregates.
    const series=base.series.filter(point=>inRange(point.date));
    const statistics=weightStatistics(series,complete,base.statistics.trendPending);
    if(!complete&&series.at(-1)!==base.series.at(-1))statistics.latestTrendKg=null;
    const previous=base.series.filter(point=>point.date<range.start).at(-1)
      ??(base.previous&&base.previous.date<range.start?base.previous:null);
    return {...base,series,statistics,editableWeighIns:base.editableWeighIns.filter(weight=>inRange(weight.date)),previous};
  }

  const series: ProgressWeightPoint[] = Array.from(seriesMap.entries())
    .filter(([date]) => date >= range.start && date <= range.end)
    .sort(([d1], [d2]) => d1.localeCompare(d2))
    .map(([date, val]) => ({ date, ...val, trendKg: affectedFrom && date >= affectedFrom ? null : val.trendKg }));
  const priorEntry = Array.from(seriesMap.entries())
    .filter(([date]) => date < range.start)
    .sort(([d1], [d2]) => d1.localeCompare(d2))
    .at(-1);
  const previous: ProgressWeightPoint | null = priorEntry
    ? { date: priorEntry[0], scaleKg: priorEntry[1].scaleKg, trendKg: affectedFrom && priorEntry[0] >= affectedFrom ? null : priorEntry[1].trendKg }
    : null;

  const editableWeighIns = Array.from(editableMap.values())
    .filter(w => !w.deleted && w.date >= range.start && w.date <= range.end)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 50);

  return {
    statistics: weightStatistics(series,complete,true),
    series,
    editableWeighIns,
    previous,
    historyUnavailable: base.historyUnavailable
  };
}
