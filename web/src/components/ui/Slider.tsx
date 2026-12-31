import {useRef,useCallback,type KeyboardEvent,type ReactNode} from 'react';
import {FieldFrame} from './Form';
import {RecommendedEnds,SliderNudge} from './SliderHelpers';
import {usePointerGesture} from './usePointerGesture';
import {dragValue,nudgeValue} from '../../lib/sliderSnap';
import {hapticTick} from '../../lib/haptics';

export interface SliderProps {
  id: string;
  name: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Page Up/Down moves to the next multiple of this; five steps by default. Lets a fine step keep a coarse keyboard jump. */
  pageStep?: number;
  /** Rounder distance for dragging, when `step` is finer than a finger can aim. */
  dragStep?: number;
  /** Shows − and + beside the value, each moving to the next multiple of this. */
  nudgeStep?: number;
  hint?: ReactNode;
  ariaLabel?: string;
  valueDisplay?: ReactNode;
  formatValue?: (val: number) => string;
  onChange: (value: number) => void;
  className?: string;
  /** Both ends catch a drag and can be pressed to go straight there. */
  recommendedRange?: [number, number];
  formatRecommended?: (val: number) => string;
  showLabel?: boolean;
  disabled?: boolean;
}

export function Slider({
  id,
  name,
  label,
  value,
  min,
  max,
  step = 0.05,
  pageStep,
  dragStep,
  nudgeStep,
  hint,
  ariaLabel,
  valueDisplay,
  formatValue,
  onChange,
  className = '',
  recommendedRange,
  formatRecommended,
  showLabel = true,
  disabled = false
}: SliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const clampAndSnap = useCallback((raw: number) => {
    const clamped = Math.min(Math.max(raw, min), max);
    const steps = Math.round((clamped - min) / step);
    const snapped = Number((min + steps * step).toFixed(4));
    return Math.min(Math.max(snapped, min), max);
  }, [min, max, step]);

  const updateFromPointer = useCallback((clientX: number, initial: boolean) => {
    if (!trackRef.current) return;
    const rect = gesture.geometry.read();
    if(!rect)return;
    if (rect.width <= 0) return;
    const ratio = (clientX - rect.left) / rect.width;
    const rawValue = min + ratio * (max - min);
    // Just under one step of reach: the ends are easy to hit and their neighbours can still be chosen.
    const nextValue = dragStep
      ? dragValue(rawValue, {min, max, step: dragStep, stops: recommendedRange, reach: dragStep * 0.9})
      : clampAndSnap(rawValue);
    if (nextValue !== value) {
      if (!initial && recommendedRange?.includes(nextValue)) hapticTick();
      onChange(nextValue);
    }
  }, [min, max, clampAndSnap, value, onChange, dragStep, recommendedRange]);

  const gesture=usePointerGesture(trackRef,(x,_y,initial)=>updateFromPointer(x,initial),!disabled);
  const isSliding=gesture.dragging;

  const valueRef = useRef(value);
  valueRef.current = value;

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    gesture.cancel();
    const current = valueRef.current;
    let next = current;
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = clampAndSnap(current + step);
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        next = clampAndSnap(current - step);
        break;
      case 'PageUp':
        next = nudgeValue(current, 1, pageStep ?? step * 5, min, max);
        break;
      case 'PageDown':
        next = nudgeValue(current, -1, pageStep ?? step * 5, min, max);
        break;
      case 'Home':
        next = min;
        break;
      case 'End':
        next = max;
        break;
      default:
        return;
    }
    e.preventDefault();
    if (next !== current) {
      valueRef.current = next;
      onChange(next);
    }
  };

  const percent = Math.min(Math.max(((value - min) / (max - min)) * 100, 0), 100);
  const formattedText = formatValue ? formatValue(value) : `${value}`;

  const hasRec = recommendedRange && recommendedRange.length === 2;
  const recMinVal = hasRec ? Math.min(recommendedRange[0], recommendedRange[1]) : 0;
  const recMaxVal = hasRec ? Math.max(recommendedRange[0], recommendedRange[1]) : 0;
  const recMinPercent = hasRec
    ? Math.min(Math.max(((recMinVal - min) / (max - min)) * 100, 0), 100)
    : 0;
  const recMaxPercent = hasRec
    ? Math.min(Math.max(((recMaxVal - min) / (max - min)) * 100, 0), 100)
    : 0;
  const recWidth = recMaxPercent - recMinPercent;
  const shownValue = valueDisplay ?? <span className="slider-current-badge">{formattedText}</span>;

  return (
    <FieldFrame label={label} className={`field slider-field ${className}`.trim()}>
      {showLabel && <div className="field-label-row">
        <span id={`${id}-label`} className="slider-label">{label}</span>
        <div className="slider-value-display">
          {nudgeStep
            ? <SliderNudge label={label} step={nudgeStep} value={value} min={min} max={max} disabled={disabled} onChange={onChange}>{shownValue}</SliderNudge>
            : shownValue}
        </div>
      </div>}

      <div
        id={id}
        ref={trackRef}
        className={`custom-slider${disabled ? ' is-disabled' : ''}${isSliding ? ' is-sliding' : ''}`}
        data-sliding={isSliding || undefined}
        role="slider"
        tabIndex={0}
        aria-labelledby={showLabel ? `${id}-label` : undefined}
        aria-label={showLabel ? (ariaLabel ?? undefined) : (ariaLabel ?? label)}
        aria-describedby={hint ? `${id}-hint` : undefined}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={formattedText}
        {...gesture.bind}
        onKeyDown={handleKeyDown}
        aria-disabled={disabled || undefined}
      >
        <div className="custom-slider-track">
          {hasRec && (
            <div
              className="custom-slider-zone recommended"
              style={{left: `${recMinPercent}%`, width: `${recWidth}%`}}
              aria-hidden="true"
            />
          )}
          <div className="custom-slider-fill" style={{transform: `scaleX(${percent/100})`}} />
        </div>
        <div
          className="custom-slider-thumb"
          style={{left: `${percent}%`}}
          aria-hidden="true"
        />
        <input type="hidden" name={name} value={value} disabled={disabled} />
      </div>

      {hasRec && (
        <RecommendedEnds
          ends={[{value: recMinVal, at: recMinPercent}, {value: recMaxVal, at: recMaxPercent}]}
          current={value}
          disabled={disabled}
          format={formatRecommended ?? formatValue ?? String}
          onChange={onChange}
        />
      )}

      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </FieldFrame>
  );
}

export {CircularSlider,type CircularSliderProps} from './CircularSlider';
