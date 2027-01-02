import {useEffect, useId, useRef, useState} from 'react';
import {Check, ChevronDown} from 'lucide-react';
import {useDismissablePopover} from './useDismissablePopover';
import {revealInList} from '../../lib/revealInList';

interface CalendarDropdownProps {
  label: string;
  value: number;
  options: {value: number; label: string}[];
  onChange: (value: number) => void;
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  id?: string;
  name?: string;
  className?: string;
  selectClassName?: string;
  menuClassName?: string;
}

/** The month, or the year, a calendar shows: a compact list under its own button. */
export function CalendarDropdown({
  label,
  value,
  options,
  onChange,
  isOpen,
  onToggle,
  onClose,
  id: idProp,
  name: nameProp,
  className = '',
  selectClassName = '',
  menuClassName = '',
}: CalendarDropdownProps) {
  const generatedId = useId();
  const id = idProp ?? generatedId;
  const name = nameProp ?? id;
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [focusedIndex, setFocusedIndex] = useState(-1);

  const selectedIndex = options.findIndex(o => o.value === value);
  const selectedOption = options[selectedIndex];

  useEffect(() => {
    if (isOpen) {
      setFocusedIndex(selectedIndex >= 0 ? selectedIndex : 0);
      requestAnimationFrame(() => {
        if (listRef.current) {
          const selectedEl = listRef.current.querySelector('[aria-selected="true"]') as HTMLElement | null;
          if (selectedEl) revealInList(listRef.current, selectedEl, 'center');
        }
      });
    }
  }, [isOpen, selectedIndex]);

  useDismissablePopover(isOpen, [containerRef], onClose);

  useEffect(() => {
    if (isOpen && focusedIndex >= 0 && listRef.current) {
      const el = listRef.current.children[focusedIndex] as HTMLElement | undefined;
      if (el) revealInList(listRef.current, el);
    }
  }, [isOpen, focusedIndex]);

  const handleSelect = (val: number) => {
    onChange(val);
    onClose();
    triggerRef.current?.focus({preventScroll: true});
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Down' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        onToggle();
      }
      return;
    }

    if (e.key === 'ArrowDown' || e.key === 'Down') {
      e.preventDefault();
      e.stopPropagation();
      setFocusedIndex(prev => Math.min(options.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp' || e.key === 'Up') {
      e.preventDefault();
      e.stopPropagation();
      setFocusedIndex(prev => Math.max(0, prev - 1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      if (focusedIndex >= 0 && focusedIndex < options.length) {
        handleSelect(options[focusedIndex].value);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      triggerRef.current?.focus({preventScroll: true});
    } else if (e.key === 'Tab') {
      onClose();
    }
  };

  return (
    <div className={`calendar-dropdown-wrapper ${className}`.trim()} ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`calendar-dropdown-trigger ${isOpen ? 'open' : ''}`}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={onToggle}
        onKeyDown={handleKeyDown}
      >
        <span className="calendar-dropdown-text">{selectedOption?.label ?? value}</span>
        <ChevronDown size={14} className={`calendar-dropdown-chevron ${isOpen ? 'rotated' : ''}`} />
      </button>

      <select
        id={id}
        name={name}
        className={`accessible-native-select ${selectClassName}`.trim()}
        aria-label={label}
        value={value}
        onChange={e => onChange(Number(e.target.value))}
        tabIndex={-1}
      >
        {options.map(opt => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      {isOpen && (
        <ul
          ref={listRef}
          className={`calendar-dropdown-menu ${menuClassName}`.trim()}
          role="listbox"
          aria-label={label}
          tabIndex={-1}
          onKeyDown={handleKeyDown}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isFocused = idx === focusedIndex;
            return (
              <li
                key={opt.value}
                role="option"
                aria-selected={isSelected}
                className={`calendar-dropdown-option ${isSelected ? 'selected' : ''} ${isFocused ? 'focused' : ''}`}
                onClick={() => handleSelect(opt.value)}
                onMouseEnter={() => setFocusedIndex(idx)}
              >
                <span className="calendar-dropdown-label">{opt.label}</span>
                {isSelected && <Check size={13} className="calendar-dropdown-check" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
