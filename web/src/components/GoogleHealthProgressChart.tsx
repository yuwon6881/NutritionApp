import {useId, type ReactNode} from 'react';
import {Footprints} from 'lucide-react';
import {EmptyState} from './ui/EmptyState';
import {number,readableDate} from '../lib/format';
import {GoogleHealthDay, GoogleHealthFreshness, GoogleHealthStatus, calculateKnownDayAverage} from '../lib/googleHealth';
import {niceTicks} from '../lib/barChart';
import {bucketAxisLabel, dateSpan} from '../lib/chartLabels';
import {Button} from './ui/Button';
import {BAR_AXIS_WIDTH, BarChartFrame, BarChartNav, SelectedSlot} from './ui/BarChartFrame';
import {useBarViewport, useRevealBar} from './ui/useBarViewport';
import {useChartScrub} from './ui/useChartScrub';
import {SkeletonRegion} from './ui/Skeleton';
import {SkeletonChart,SkeletonReadout,SkeletonStats} from './ui/ChartSkeletons';
import {ChartStats} from './ChartStats';
import {SingleReadout} from './ChartReadout';

interface GoogleHealthProgressChartProps {
  days: GoogleHealthDay[];
  status: GoogleHealthStatus;
  freshness: GoogleHealthFreshness;
  todayDate?: string;
  loading?: boolean;
  onOpenSettings?: () => void;
  children?: ReactNode;
}

const HEIGHT = 196;
const TOP = 12;
const BASE = 154;
const LABEL_Y = 172;

/** A finished day against the average, in words: "1,204 above average". */
function versusAverage(count: number, average: number) {
  const difference = Math.round(count - average);
  if (difference === 0) return 'at your average';
  return `${number(Math.abs(difference))} ${difference > 0 ? 'above' : 'below'} average`;
}

const compactSteps = (value: number) => value >= 1000 ? `${number(value / 1000, 1)}k` : number(value);

export function GoogleHealthProgressChart({
  days,
  status,
  freshness,
  todayDate,
  loading = false,
  onOpenSettings,
  children,
}: GoogleHealthProgressChartProps) {
  const viewport = useBarViewport(days.length);
  const scrub = useChartScrub(days.map((_, index) => viewport.slot * (index + .5)), {tapToSelect: true});
  useRevealBar(viewport, scrub.index);
  const readoutId = useId();

  if (status === 'disconnected') {
    return (
      <section className="panel google-health-progress-section" aria-labelledby="gh-progress-title">
        <h2 id="gh-progress-title" className="sr-only">Google Health steps</h2>
        <EmptyState icon={Footprints} title="Google Health not connected" description="Connect it to see your daily steps here."
          action={onOpenSettings && <Button variant="secondary" onClick={onOpenSettings}>Open connected apps</Button>}/>
        {children}
      </section>
    );
  }

  const completedDays = todayDate ? days.filter(d => d.date !== todayDate) : days;
  const average = calculateKnownDayAverage(completedDays);
  const known = completedDays.flatMap(d => d.count === null || d.count === undefined ? [] : [d.count]);
  const hasRenderableHistory = days.some(d => d.count !== null && d.count !== undefined);
  const selected = days[scrub.index];
  const selectedCount = selected?.count ?? null;

  const ticks = niceTicks(0, Math.max(1000, ...days.map(d => d.count ?? 0)), 3);
  const ceiling = ticks.at(-1)!;
  const y = (value: number) => BASE - value / ceiling * (BASE - TOP);
  const {slot, contentWidth} = viewport;
  const bar = Math.max(6, Math.min(26, slot * .56));
  const axis = ticks.map(value => <text key={value} x={BAR_AXIS_WIDTH - 8} y={y(value) + 4} textAnchor="end">{compactSteps(value)}</text>);
  const visibleSpan = days.length ? dateSpan(days[viewport.edges.first]?.date ?? days[0].date, days[viewport.edges.last]?.date ?? days.at(-1)!.date) : '';

  return (
    <section className="panel google-health-progress-section" aria-labelledby="gh-progress-title">
      <h2 id="gh-progress-title" className="sr-only">Google Health steps</h2>
      {known.length > 0 && <ChartStats items={[
        {label: 'Daily average', value: number(average), unit: 'steps', note: freshness === 'stale' ? 'May be out of date' : undefined},
        {label: 'Highest day', value: number(Math.max(...known)), unit: 'steps'},
        {label: 'Days recorded', value: String(known.length), unit: `of ${completedDays.length}`},
      ]}/>}

      {loading && days.length === 0 ? (
        <SkeletonRegion label="Loading step history…">
          <SkeletonStats count={3}/>
          <SkeletonReadout/>
          <SkeletonChart height={HEIGHT}/>
        </SkeletonRegion>
      ) : !hasRenderableHistory ? (
        <EmptyState icon={Footprints} title={freshness === 'unavailable' ? 'Step history unavailable.' : 'No steps recorded.'} description={freshness === 'unavailable' ? 'Try again in a moment.' : 'Steps from Google Health appear here once they sync.'}/>
      ) : (
        <div className="chart-scrub step-chart" role="group" aria-label="Step chart. Tap a bar or use the left and right arrow keys to read a day." aria-describedby={readoutId} {...scrub.groupProps}>
          {/* The readout always holds a day, so selecting a bar never moves the chart. */}
          {selected && <SingleReadout id={readoutId} date={selected.date} label="Steps" absent={selectedCount === null}
            detail={selectedCount === null ? '' : selected.date === todayDate ? 'so far today' : average === null ? '' : versusAverage(selectedCount, average)}>
            {selectedCount === null ? 'Not recorded' : <>{number(selectedCount)} <small>steps</small></>}
          </SingleReadout>}
          <BarChartNav range={visibleSpan} unit="steps" viewport={viewport} pager="days"/>
          <BarChartFrame viewport={viewport} height={HEIGHT} axis={axis} plotProps={scrub.svgProps}
            label={`Daily step counts over the last 30 days. Average is ${average !== null ? number(average) : 'unavailable'} steps per day.`}>
            {selected && <SelectedSlot index={scrub.index} slot={slot} top={TOP - 8} bottom={HEIGHT - 2}/>}
            {ticks.map(value => <line key={value} className={value === 0 ? 'chart-baseline' : 'chart-grid'} x1={0} x2={contentWidth} y1={y(value)} y2={y(value)}/>)}
            {days.map((day, index) => {
              const x = slot * (index + .5) - bar / 2;
              const [weekday, date] = bucketAxisLabel(day.date, 'daily');
              const center = slot * (index + .5);
              const label = <text className={index === scrub.index ? 'bar-axis-label is-selected' : 'bar-axis-label'} x={center} y={LABEL_Y} textAnchor="middle"><tspan x={center}>{weekday}</tspan><tspan x={center} dy="14">{date}</tspan></text>;
              if (day.count === null || day.count === undefined) {
                return <g key={day.date}><rect className="bar-missing" x={x} y={BASE - 3} width={bar} height={3} rx={1.5}/>{label}</g>;
              }
              const top = y(day.count);
              return <g key={day.date}>
                <rect className={`bar-rect${day.count === 0 ? ' zero-bar' : ''}${day.date === todayDate ? ' partial-bar' : ''}`} x={x} y={Math.min(top, BASE - 2)} width={bar} height={Math.max(2, BASE - top)} rx={Math.min(6, bar / 2.2)}/>
                {label}
              </g>;
            })}
            {average !== null && <line className="average-line" x1={0} x2={contentWidth} y1={y(average)} y2={y(average)}/>}
          </BarChartFrame>
          <ul className="chart-legend" aria-label="Step chart key">
            {known.length > 0 && <li><span className="legend-swatch swatch-steps" aria-hidden="true"/>Recorded steps</li>}
            {days.some(d => d.date === todayDate && d.count != null) && <li><span className="legend-swatch swatch-steps-partial" aria-hidden="true"/>Today so far</li>}
            {average !== null && <li><span className="legend-line swatch-average" aria-hidden="true"/>Average</li>}
            {days.some(d => d.count == null) && <li><span className="legend-swatch swatch-missing" aria-hidden="true"/>Not recorded</li>}
          </ul>
        </div>
      )}

      {/* Screen-reader accessible step summary */}
      <div className="sr-only">
        <table>
          <caption>Daily step history for the last 30 days</caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Steps</th>
            </tr>
          </thead>
          <tbody>
            {days.map(d => (
              <tr key={d.date}>
                <td>{readableDate(d.date)}</td>
                <td>{d.count !== null ? number(d.count) : 'Not recorded'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {children}
    </section>
  );
}
