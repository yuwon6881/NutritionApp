import {describe,expect,it} from 'vitest';
import {dayForKey} from './calendarKeys';

describe('dayForKey',()=>{
  it('moves by a day and by a week, across months and years',()=>{
    expect(dayForKey('2027-01-01','ArrowLeft',false)).toBe('2026-12-31');
    expect(dayForKey('2026-12-31','ArrowRight',false)).toBe('2027-01-01');
    expect(dayForKey('2027-01-02','ArrowUp',false)).toBe('2026-12-26');
    expect(dayForKey('2027-02-27','ArrowDown',false)).toBe('2027-03-06');
  });
  it('reaches both ends of a week that starts on Sunday',()=>{
    expect(dayForKey('2027-01-06','Home',false)).toBe('2027-01-03');
    expect(dayForKey('2027-01-06','End',false)).toBe('2027-01-09');
    expect(dayForKey('2027-01-03','Home',false)).toBe('2027-01-03');
  });
  it('moves by a month or a year, to the last day of a shorter month',()=>{
    expect(dayForKey('2027-03-31','PageUp',false)).toBe('2027-02-28');
    expect(dayForKey('2027-01-31','PageDown',false)).toBe('2027-02-28');
    expect(dayForKey('2028-02-29','PageUp',true)).toBe('2027-02-28');
    expect(dayForKey('2027-01-02','PageDown',true)).toBe('2028-01-02');
  });
  it('stays inside the days that can be chosen',()=>{
    expect(dayForKey('2027-01-02','ArrowRight',false,undefined,'2027-01-02')).toBe('2027-01-02');
    expect(dayForKey('2027-01-02','PageUp',false,'2026-12-20')).toBe('2026-12-20');
  });
  it('leaves every other key alone',()=>{
    expect(dayForKey('2027-01-02','Enter',false)).toBeNull();
    expect(dayForKey('2027-01-02','Tab',false)).toBeNull();
  });
});
