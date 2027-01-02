import {describe,expect,it} from 'vitest';
import {nextSearchPause,noteSearch,typingPause} from './searchPace';

const NOW=1_800_000_000_000;
/** `count` searches spread over the last `seconds`. */
const spread=(count:number,seconds:number)=>Array.from({length:count},(_,index)=>NOW-seconds*1000+index*(seconds*1000/Math.max(count,1)));

describe('the pause before a typed food search',()=>{
  it('is short for an ordinary minute of logging',()=>{
    expect(typingPause([],NOW)).toBe(300);
    expect(typingPause(spread(19,50),NOW)).toBe(300);
  });
  it('grows as the minute fills up',()=>{
    expect(typingPause(spread(20,50),NOW)).toBe(700);
    expect(typingPause(spread(36,50),NOW)).toBe(1200);
  });
  it('forgets searches older than a minute',()=>{
    expect(typingPause(spread(40,50).map(at=>at-60_000),NOW)).toBe(300);
  });
  it('waits for room once the minute is full',()=>{
    expect(typingPause(spread(50,50),NOW)).toBe(10_000);
    expect(typingPause(spread(55,55),NOW)).toBe(10_000);
  });
  it('never lets someone typing without a break reach the limit of 60 a minute',()=>{
    const sent:number[]=[];
    for(let at=0;at<300_000;at+=typingPause(sent,at))sent.push(at);
    const busiest=Math.max(...sent.map(start=>sent.filter(at=>at>=start&&at<start+60_000).length));
    expect(busiest).toBeLessThanOrEqual(52);
  });
  it('counts the searches this device sent',()=>{
    for(let index=0;index<20;index++)noteSearch(NOW);
    expect(nextSearchPause(NOW+1000)).toBe(700);
    expect(nextSearchPause(NOW+60_000)).toBe(300);
  });
});
