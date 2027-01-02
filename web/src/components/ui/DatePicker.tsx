import {FieldFrame} from './Form';
import {useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent} from 'react';
import {createPortal} from 'react-dom';
import {Calendar, ChevronLeft, ChevronRight} from 'lucide-react';
import {CalendarDropdown} from './CalendarDropdown';
import {useDismissablePopover} from './useDismissablePopover';
import {useViewportAlign} from './useViewportAlign';
import {dayForKey} from '../../lib/calendarKeys';
import {readableDate} from '../../lib/format';
import {useProfileClock} from './ProfileClock';

export interface DatePickerProps {
  label: string;
  value: string; // ISO yyyy-mm-dd
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  hint?: string;
  hintPlacement?: 'below' | 'label';
  missing?: string;
  validate?:()=>string|undefined;
  id?: string;
  name?: string;
  className?: string;
  autoComplete?: string;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function parseIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
}

function toIso(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatDisplay(iso: string): string {
  if (!iso) return 'Select date';
  // A spelled-out month: 11/10 reads as two different days to different people.
  return readableDate(iso);
}

/** Full, unambiguous date for assistive tech; the visible cell shows only the day number. */
function fullDateLabel(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

export function DatePicker({
  label,
  value,
  onChange,
  min,
  max,
  required = false,
  disabled = false,
  hint,
  hintPlacement = 'below',
  missing,
  validate,
  id: idProp,
  name: nameProp,
  className = '',
  autoComplete = 'off',
}: DatePickerProps) {
  const generatedId = useId();
  const id = idProp ?? generatedId;
  const name = nameProp ?? idProp ?? id;
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [activeDropdown, setActiveDropdown] = useState<'month' | 'year' | null>(null);
  const [popoverPosition, setPopoverPosition] = useState<{left:number;top:number}|null>(null);
  const closeCalendar = () => {setIsOpen(false);setActiveDropdown(null);setPopoverPosition(null);triggerRef.current?.focus({preventScroll:true});};

  const alignPopover = () => {
    const popover=popoverRef.current;
    const anchor=triggerRef.current;
    if(!popover||!anchor)return;
    const anchorRect=anchor.getBoundingClientRect();
    const host=containerRef.current?.closest('dialog');
    const hostRect=host?.getBoundingClientRect();
    const viewportWidth=window.visualViewport?.width??window.innerWidth;
    const viewportHeight=window.visualViewport?.height??window.innerHeight;
    const popoverWidth=popover.offsetWidth;
    const popoverHeight=popover.offsetHeight;
    const left=Math.max(12,Math.min(anchorRect.left,viewportWidth-popoverWidth-12));
    const below=anchorRect.bottom+6;
    const above=anchorRect.top-6-popoverHeight;
    const beside=below+popoverHeight<=viewportHeight-12||above<12?below:above;
    // On a screen with room neither below nor above, it covers the field rather than run off the edge.
    const top=Math.max(12,Math.min(beside,viewportHeight-popoverHeight-12));
    setPopoverPosition(hostRect
      ?{left:left-hostRect.left,top:top-hostRect.top}
      :{left:left+window.scrollX,top:top+window.scrollY});
  };
  // A fresh opening starts unplaced (hidden) until the first measurement.
  useLayoutEffect(()=>{if(isOpen)setPopoverPosition(null);},[isOpen]);
  useViewportAlign(isOpen,alignPopover);

  const clock = useProfileClock();
  const initialDate = parseIso(value || clock.today());
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());

  // Update view when value changes externally
  useEffect(() => {
    if (value) {
      const d = parseIso(value);
      setViewYear(d.getFullYear());
      setViewMonth(d.getMonth());
    }
  }, [value]);

  useDismissablePopover(isOpen, [containerRef, popoverRef], () => {
    setActiveDropdown(null);
    setIsOpen(false);
    setPopoverPosition(null);
  });

  useEffect(()=>{
    if(!isOpen)return;
    const handleEscape=(event:KeyboardEvent)=>{
      if(event.key==='Escape'&&!activeDropdown){event.preventDefault();closeCalendar();}
    };
    document.addEventListener('keydown',handleEscape);
    return()=>document.removeEventListener('keydown',handleEscape);
  },[isOpen,activeDropdown]);

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay(); // 0 = Sun
  const minimumYear = min ? parseIso(min).getFullYear() : 1900;
  const maximumYear = max ? parseIso(max).getFullYear() : Math.max(parseIso(clock.today()).getFullYear(), viewYear);
  const calendarYears = Array.from({length:Math.max(1,maximumYear-minimumYear+1)},(_,index)=>minimumYear+index);
  const monthOptions = MONTHS.map((month, index) => ({value: index, label: month}));
  const yearOptions = calendarYears.map(year => ({value: year, label: String(year)}));

  // A month wholly outside min/max has no selectable day, so its arrow is disabled instead of leading nowhere.
  const prevDisabled = Boolean(min && toIso(new Date(viewYear, viewMonth, 0)) < min);
  const nextDisabled = Boolean(max && toIso(new Date(viewYear, viewMonth + 1, 1)) > max);

  const prevMonth = () => {
    setActiveDropdown(null);
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear(y => y - 1);
    } else {
      setViewMonth(m => m - 1);
    }
  };

  const nextMonth = () => {
    setActiveDropdown(null);
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear(y => y + 1);
    } else {
      setViewMonth(m => m + 1);
    }
  };

  const handleSelectDay = (day: number) => {
    setActiveDropdown(null);
    const selected = new Date(viewYear, viewMonth, day);
    const iso = toIso(selected);
    onChange(iso);
    closeCalendar();
  };

  const todayIso = clock.today();

  // One day takes part in the Tab order: the one the arrow keys reached, else the chosen one, today, or the first to choose.
  const [keyed, setKeyed] = useState<{iso: string} | null>(null);
  const inView = (iso: string) => iso.startsWith(toIso(new Date(viewYear, viewMonth, 1)).slice(0, 8)) && (!min || iso >= min) && (!max || iso <= max);
  const monthStart = toIso(new Date(viewYear, viewMonth, 1));
  const tabDay = [keyed?.iso, value, todayIso, min && min > monthStart ? min : monthStart].find(iso => iso && inView(iso));
  const placed = popoverPosition !== null;
  const focusDay = () => {
    const calendar = popoverRef.current;
    (calendar?.querySelector<HTMLElement>('.calendar-day-btn[tabindex="0"]') ?? calendar?.querySelector<HTMLElement>('button:not(:disabled)'))?.focus({preventScroll: true});
  };
  // The calendar takes the focus once it is placed, as any dialog does; until then it is hidden and cannot.
  useEffect(() => { if (isOpen && placed) focusDay(); }, [isOpen, placed]);
  useEffect(() => { if (!isOpen) setKeyed(null); }, [isOpen]);
  // A day reached by key takes the focus once its month is drawn.
  useEffect(() => { if (keyed) focusDay(); }, [keyed]);

  const handleCalendarKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      // Tab goes round inside the calendar and never closes it.
      event.stopPropagation();
      const stops = [...popoverRef.current!.querySelectorAll<HTMLElement>('button:not(:disabled):not([tabindex="-1"])')];
      const edge = event.shiftKey ? stops[0] : stops.at(-1);
      if (document.activeElement !== edge) return;
      event.preventDefault();
      (event.shiftKey ? stops.at(-1) : stops[0])?.focus({preventScroll: true});
      return;
    }
    const from = (event.target as HTMLElement).closest<HTMLElement>('.calendar-day-btn')?.dataset.day;
    const next = from && dayForKey(from, event.key, event.shiftKey, min, max);
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    if (next === from) return;
    const day = parseIso(next);
    setKeyed({iso: next});
    setViewYear(day.getFullYear());
    setViewMonth(day.getMonth());
  };

  // Build grid of 42 cells (6 weeks)
  const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();
  const cells: {day: number; currentMonth: boolean; iso: string}[] = [];

  // Previous month trailing days
  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const pm = viewMonth === 0 ? 11 : viewMonth - 1;
    const py = viewMonth === 0 ? viewYear - 1 : viewYear;
    cells.push({
      day: d,
      currentMonth: false,
      iso: toIso(new Date(py, pm, d)),
    });
  }

  // Current month days
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      day: d,
      currentMonth: true,
      iso: toIso(new Date(viewYear, viewMonth, d)),
    });
  }

  // Next month leading days
  const remaining = 42 - cells.length;
  for (let d = 1; d <= remaining; d++) {
    const nm = viewMonth === 11 ? 0 : viewMonth + 1;
    const ny = viewMonth === 11 ? viewYear + 1 : viewYear;
    cells.push({
      day: d,
      currentMonth: false,
      iso: toIso(new Date(ny, nm, d)),
    });
  }

  return (
    <FieldFrame label={label} missing={missing} validate={validate} className={`field date-picker-field ${className}`.trim()} ref={containerRef} onKeyDown={event=>{if(isOpen&&event.key==='Tab'){if(event.shiftKey)closeCalendar();else{event.preventDefault();focusDay();}return;}if(!activeDropdown&&isOpen&&event.key==='Escape'){event.preventDefault();event.stopPropagation();closeCalendar();}}}>
      <label htmlFor={id} className="date-picker-label" onClick={e => { e.preventDefault(); triggerRef.current?.focus(); setIsOpen(o => !o); }}>
        <span>{label}</span>
        {hint && hintPlacement === 'label' && <small id={`${id}-hint`}>{hint}</small>}
      </label>

      <div className="date-picker-wrapper">
        <button
          ref={triggerRef}
          data-validation-focus
          aria-label={`Choose ${label.toLowerCase()}`}
          aria-describedby={[`${id}-value`,hint?`${id}-hint`:undefined].filter(Boolean).join(' ')}
          type="button"
          id={`${id}-trigger`}
          className={`custom-date-trigger ${isOpen ? 'open' : ''} ${disabled ? 'disabled' : ''}`}
          onClick={() => !disabled && setIsOpen(o => !o)}
          disabled={disabled}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
        >
          <span id={`${id}-value`} className="date-display">{formatDisplay(value)}</span>
          <Calendar size={18} className="date-icon" aria-hidden="true" />
        </button>

        {/* Underlying native input kept synced for form submission & automated tools */}
        <input
          id={id}
          name={name}
          type="date"
          autoComplete={autoComplete}
          value={value}
          onChange={e => onChange(e.target.value)}
          min={min}
          max={max}
          required={required}
          disabled={disabled}
          className="accessible-native-date"
          tabIndex={-1}
        />

        {isOpen&&createPortal(
          <div ref={popoverRef} className="custom-calendar-popover" role="dialog" aria-label={label} onKeyDown={handleCalendarKey}
            style={{left:popoverPosition?.left??0,top:popoverPosition?.top??0,visibility:popoverPosition?'visible':'hidden'}}>
            <div className="calendar-header">
              <div className="calendar-nav-group">
                <button type="button" className="calendar-nav-btn" onClick={prevMonth} disabled={prevDisabled} aria-label="Previous month">
                  <ChevronLeft size={16} />
                </button>
              </div>
              <div className="calendar-title-controls">
                <CalendarDropdown
                  id={`${id}-month`}
                  name={`${name}_month`}
                  label="Choose month"
                  value={viewMonth}
                  options={monthOptions}
                  onChange={m => setViewMonth(m)}
                  isOpen={activeDropdown === 'month'}
                  onToggle={() => setActiveDropdown(curr => curr === 'month' ? null : 'month')}
                  onClose={() => setActiveDropdown(null)}
                  selectClassName="calendar-title-select"
                />
                <CalendarDropdown
                  id={`${id}-year`}
                  name={`${name}_year`}
                  label="Choose year"
                  value={viewYear}
                  options={yearOptions}
                  onChange={y => setViewYear(y)}
                  isOpen={activeDropdown === 'year'}
                  onToggle={() => setActiveDropdown(curr => curr === 'year' ? null : 'year')}
                  onClose={() => setActiveDropdown(null)}
                  selectClassName="calendar-title-select calendar-year-select"
                  menuClassName="year-menu"
                />
              </div>
              <div className="calendar-nav-group">
                <button type="button" className="calendar-nav-btn" onClick={nextMonth} disabled={nextDisabled} aria-label="Next month">
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            <div className="calendar-weekdays">
              {WEEKDAYS.map((wd, i) => (
                <span key={i} className="weekday-header">
                  {wd}
                </span>
              ))}
            </div>

            <div className="calendar-grid">
              {cells.map((cell, idx) => {
                const isSelected = cell.iso === value;
                const isToday = cell.iso === todayIso;
                const isOutOfBounds = Boolean((min && cell.iso < min) || (max && cell.iso > max));
                const isDisabled = !cell.currentMonth || isOutOfBounds;

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={isDisabled}
                    data-day={cell.iso}
                    tabIndex={cell.iso === tabDay ? 0 : -1}
                    aria-label={fullDateLabel(cell.iso)}
                    aria-pressed={isSelected}
                    aria-current={isToday ? 'date' : undefined}
                    className={`calendar-day-btn ${cell.currentMonth ? 'current-month' : 'other-month'} ${
                      isSelected ? 'selected' : ''
                    } ${isToday ? 'today' : ''}`}
                    onClick={() => handleSelectDay(cell.day)}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            <div className="calendar-footer">
              <button
                type="button"
                className="calendar-action-btn"
                onClick={() => {
                  const iso = clock.today();
                  if ((!min || iso >= min) && (!max || iso <= max)) {
                    onChange(iso);
                    closeCalendar();
                  }
                }}
              >
                Today
              </button>
              <button
                type="button"
                className="calendar-action-btn secondary"
                onClick={closeCalendar}
              >
                Close
              </button>
            </div>
          </div>,
          containerRef.current?.closest('dialog')??document.body
        )}
      </div>

      {hint && hintPlacement === 'below' && <small id={`${id}-hint`}>{hint}</small>}
    </FieldFrame>
  );
}
