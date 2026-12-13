import {Dumbbell, ArrowUpRight, LoaderCircle} from 'lucide-react';
import type {TrainingSummary, CoachingSettings} from '../types';
import {readableDate, shortDate, today, weekdayShort} from '../lib/format';
import {displayWeight, unitsFor, weightLabel} from '../lib/units';
import {Button} from './ui/Button';
import {CardFeedback} from './ui/CardFeedback';
import {SkeletonBlock} from './ui/Skeleton';

const UP_NEXT_LIMIT=3;

export function TrainingSummaryCard({
  summaries,
  settings,
  timeZone,
  syncedAt,
  workoutConnected,
  warning,
  loading = false,
  resolved = true,
  error,
  onOpenSettings,
  onRetry,
}: {
  summaries?: TrainingSummary[];
  settings?: CoachingSettings;
  timeZone?: string | null;
  syncedAt?: string | null;
  workoutConnected?: boolean;
  warning?: string | null;
  loading?: boolean;
  /** False until a live read has answered; the bootstrap warning is only the last stored outcome. */
  resolved?: boolean;
  error?: string | null;
  onOpenSettings?: () => void;
  onRetry?: () => void;
}) {
  const todayDate=today(timeZone??undefined);
  // Without program positions the list reads like the week: recent sessions oldest first, then
  // anything in progress, then the capped up-next program days in program order.
  const all=summaries??[];
  const isConnected = workoutConnected ?? all.length > 0;
  const inProgress=all.filter(item=>item.status==='in_progress');
  const upNext=all.filter(item=>item.status==='upcoming').slice(0,UP_NEXT_LIMIT);
  const recorded=all
    .filter(item=>item.status!=='upcoming'&&item.status!=='in_progress'&&item.localDate>=shift(todayDate,-7))
    .sort((left,right)=>right.localDate.localeCompare(left.localDate)||(right.finishedAt??'').localeCompare(left.finishedAt??'')||left.workoutName.localeCompare(right.workoutName))
    .slice(0,Math.max(0,8-inProgress.length-upNext.length))
    .reverse();

  const weeklyScheduledMap = new Map<number, TrainingSummary>();
  for (const item of all) {
    if (item.programPosition != null) {
      const existing = weeklyScheduledMap.get(item.programPosition);
      if (!existing
        || item.status === 'in_progress'
        || (item.status === 'completed' && existing.status !== 'in_progress')
        || (item.finishedAt && !existing.finishedAt)) {
        weeklyScheduledMap.set(item.programPosition, item);
      }
    }
  }
  const weeklyScheduled = Array.from(weeklyScheduledMap.values())
    .sort((a, b) => (a.programPosition ?? 0) - (b.programPosition ?? 0));

  const visible = weeklyScheduled.length > 0
    ? weeklyScheduled
    : [...recorded, ...inProgress, ...upNext];
  const unit=unitsFor(settings).weight;
  const feedbackMessage = error ?? (resolved ? warning : null);
  // Until the first answer the connection itself is unknown, so say so rather than claim "not connected".
  // Once any answer is known (live, or a stored sync time), refreshes stay quiet instead of
  // swapping a settled "No workouts" for a spinner on every background read.
  const settled = resolved || Boolean(syncedAt) || visible.length > 0;
  const pending = !settled && workoutConnected !== false;
  // Render the status line only when it has something to say; reserving its height left a gap under the title.
  const stamp = syncedAt ? new Date(syncedAt) : null;
  const zone = timeZone ?? 'Asia/Kuala_Lumpur';
  const showSync = stamp && Number.isFinite(stamp.getTime()) && (visible.length > 0 || isConnected);
  let syncLabel = '';
  if (showSync) {
    const day = new Intl.DateTimeFormat('en-CA', {timeZone:zone, year:'numeric', month:'2-digit', day:'2-digit'}).format(stamp);
    const label = day === todayDate ? 'today' : day === shift(todayDate,-1) ? 'yesterday' : readableDate(day);
    const time = stamp.toLocaleTimeString(undefined, {timeZone:zone, hour:'numeric', minute:'2-digit'});
    syncLabel = label + ' at ' + time;
  }
  return <section className="panel training-summary" aria-labelledby="training-summary-title">
    <header className="training-summary-header">
      <div className="training-icon-badge" aria-hidden="true"><Dumbbell size={20}/></div>
      <h2 id="training-summary-title">Recent and upcoming</h2>
      <div className="training-sync-status">
        {showSync && <time dateTime={syncedAt!} title={stamp.toLocaleString(undefined,{timeZone:zone,timeZoneName:'short'})}>Last synced {syncLabel}</time>}
        {loading && settled && <span className="training-refreshing-tag" role="status"><LoaderCircle size={12} className="spin" aria-hidden="true"/> Refreshing…</span>}
      </div>
    </header>
    {feedbackMessage && <CardFeedback tone="warning" title="Workout sync needs attention" message={feedbackMessage} action={onRetry ? { label: 'Retry', onClick: onRetry } : undefined} />}
    {pending ? (
      <div className="training-skeleton-list" role="status" aria-live="polite" aria-busy="true">
        <span className="sr-only">{isConnected ? 'Loading workouts' : 'Checking Workout connection'}</span>
        {[0, 1, 2].map(i => (
          <div key={i} className="training-summary-row training-row-skeleton" aria-hidden="true">
            <div className="training-row-main">
              <SkeletonBlock width={`${50 + i * 14}%`} height={16} />
              <div className="training-skeleton-sub">
                <SkeletonBlock width="68px" height={12} />
              </div>
            </div>
            <div className="training-skeleton-badge">
              <SkeletonBlock width="64px" height={22} radius={999} />
            </div>
          </div>
        ))}
      </div>
    ) : !visible.length ? (
      <div className="training-empty-state">
        <div className="training-empty-icon" aria-hidden="true">
          <Dumbbell size={22} />
        </div>
        <div className="training-empty-content">
          <p className="training-empty-title">
            {isConnected ? 'No workouts' : 'Workout not connected'}
          </p>
          <p className="training-empty-description">
            {isConnected
              ? 'Nothing up next or logged in the past 7 days.'
              : 'Connect Workout to see training here.'}
          </p>
          {!isConnected && onOpenSettings && (
            <p className="source">
              <Button presentation="plain" className="inline-link" onClick={onOpenSettings}>
                Connect Workout in Settings <ArrowUpRight size={13} aria-hidden="true" />
              </Button>
            </p>
          )}
        </div>
      </div>
    ) : (
      <div className="training-summary-list">
        {visible.map((item,index)=>{
          const completed=item.status==='completed' || Boolean(item.finishedAt);
          const scheduled=item.status==='scheduled' || !item.startedAt;
          const isUpcoming=item.status==='upcoming';
          const isInProgress=item.status==='in_progress';
          const displayDate = item.actualDate ?? (item.programPosition != null ? (item.finishedAt ? item.localDate : null) : item.localDate);
          // A program day has no calendar date, so it shows no date rather than today's.
          const when=isUpcoming?'Up next':`${shortDate(item.localDate)} · ${completed?'Completed':scheduled?'Scheduled':'In progress'}`;
          return <div className={`training-summary-row ${isUpcoming?'training-row-upcoming':''} ${isInProgress?'training-row-in-progress':''} ${completed?'training-row-completed':''}`} key={item.id || `${item.localDate}-${item.workoutName}-${index}`}>
            <div className="training-row-main">
              <strong>{item.workoutName}</strong>
              <small className="training-row-when">
                {isUpcoming ? (
                  <span className="training-tag training-tag-upcoming">Up next</span>
                ) : isInProgress ? (
                  <span className="training-tag training-tag-in-progress">
                    <span className="training-pulse-dot" aria-hidden="true" />
                    In progress
                  </span>
                ) : completed ? (
                  <span className="training-row-status-group">
                    <span className="training-tag training-tag-completed">Completed</span>
                    {displayDate && <time className="training-row-date" dateTime={displayDate}>
                      <span className="training-row-weekday">{weekdayShort(displayDate)}</span>
                      <span className="training-row-day">{shortDate(displayDate)}</span>
                    </time>}
                  </span>
                ) : (
                  <span>{when}</span>
                )}
              </small>
            </div>
            {(item.workingSetCount>0||item.externalVolumeKg!=null||item.systemVolumeKg!=null||item.averageRpe!=null)&&<dl className="training-summary-metrics">
              {item.workingSetCount>0&&<div className="training-metric"><dt>{item.workingSetCount===1?'Set':'Sets'}</dt><dd>{item.workingSetCount}</dd></div>}
              {item.externalVolumeKg!=null&&<div className="training-metric" title="External volume"><dt>Volume ({weightLabel(unit)})</dt><dd>{displayWeight(item.externalVolumeKg,unit,0)}</dd></div>}
              {item.systemVolumeKg!=null&&<div className="training-metric" title="System volume (including body weight)"><dt>System ({weightLabel(unit)})</dt><dd>{displayWeight(item.systemVolumeKg,unit,0)}</dd></div>}
              {item.averageRpe!=null&&<div className="training-metric" title="Average RPE"><dt>Avg RPE</dt><dd>{item.averageRpe.toFixed(1)}</dd></div>}
            </dl>}
          </div>;
        })}
      </div>
    )}
  </section>;
}

function shift(date:string,days:number){
  const value=new Date(`${date}T12:00:00Z`);value.setUTCDate(value.getUTCDate()+days);
  return value.toISOString().slice(0,10);
}
