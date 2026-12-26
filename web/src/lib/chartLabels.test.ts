import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {bucketAxisLabel,bucketReadoutLabel,dateSpan} from './chartLabels';

describe('chart date labels',()=>{
  // Labels leave the running year out, so the tests fix which year that is.
  beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-05T04:00:00Z'));});
  afterEach(()=>{vi.useRealTimers();});

  it('labels bars by grouping',()=>{
    expect(bucketAxisLabel('2026-09-29','daily')).toEqual(['Tue','29']);
    expect(bucketAxisLabel('2026-09-21','weekly')).toEqual(['Sep 21','']);
    expect(bucketAxisLabel('2026-09-01','monthly')).toEqual(['Sep','2026']);
  });

  it('spells out a bucket for the readout',()=>{
    expect(bucketReadoutLabel('2026-09-10','2026-09-30','monthly')).toBe('Sep 10 – 30');
    expect(bucketReadoutLabel('2026-09-29','2026-09-29','daily')).toBe('Tue, Sep 29');
    expect(bucketReadoutLabel('2025-09-29','2025-09-29','daily')).toBe('Mon, Sep 29, 2025');
    expect(bucketReadoutLabel('2026-09-21','2026-09-27','weekly')).toBe('Sep 21 – 27');
    expect(bucketReadoutLabel('2026-09-01','2026-09-30','monthly')).toBe('Sep 2026');
  });

  it('keeps date spans short and names a year only when it is not this one',()=>{
    expect(dateSpan('2026-09-28','2026-10-04')).toBe('Sep 28 – Oct 4');
    expect(dateSpan('2025-09-28','2025-10-04')).toBe('Sep 28 – Oct 4, 2025');
    expect(dateSpan('2025-12-29','2026-01-04')).toBe('Dec 29, 2025 – Jan 4, 2026');
    expect(dateSpan('2026-09-29','2026-09-29')).toBe('Sep 29');
    expect(dateSpan('2025-09-29','2025-09-29')).toBe('Sep 29, 2025');
  });
});
