import {describe,expect,it} from 'vitest';
import {nearestIndex,steppedIndex} from './chartScrub';

describe('chart scrubbing',()=>{
  it('picks the nearest point to the finger and preserves the earliest point on ties',()=>{
    expect(nearestIndex([10,50,90],62)).toBe(1);
    expect(nearestIndex([10,50,90],200)).toBe(2);
    expect(nearestIndex([10,50,90],30)).toBe(0);
    expect(nearestIndex([1,1,5],3)).toBe(0);
    expect(nearestIndex([1,5,5],9)).toBe(1);
    expect(nearestIndex([],30)).toBe(-1);
  });

  it('steps with arrow keys within the series and ignores other keys',()=>{
    expect(steppedIndex(0,'ArrowLeft',3)).toBe(0);
    expect(steppedIndex(1,'ArrowRight',3)).toBe(2);
    expect(steppedIndex(2,'ArrowRight',3)).toBe(2);
    expect(steppedIndex(1,'Home',3)).toBe(0);
    expect(steppedIndex(0,'End',3)).toBe(2);
    expect(steppedIndex(1,'Enter',3)).toBeNull();
    expect(steppedIndex(0,'ArrowRight',0)).toBeNull();
  });
});
