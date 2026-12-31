import {describe,expect,it} from 'vitest';
import {dragValue,nudgeValue} from './sliderSnap';

const loss={min:-1.5,max:-0.1,step:0.05,stops:[-1,-0.5],reach:0.045};
const gain={min:0.05,max:0.75,step:0.05,stops:[0.25,0.5],reach:0.045};

describe('dragValue',()=>{
  it('catches on a recommended end from further away than an ordinary step',()=>{
    expect(dragValue(-0.477,loss)).toBe(-0.5);
    expect(dragValue(-0.458,loss)).toBe(-0.5);
    expect(dragValue(-0.541,loss)).toBe(-0.5);
    expect(dragValue(-1.04,loss)).toBe(-1);
    expect(dragValue(-0.96,loss)).toBe(-1);
  });

  it('rests on round steps everywhere else, and every step stays reachable',()=>{
    expect(dragValue(-0.45,loss)).toBe(-0.45);
    expect(dragValue(-0.713,loss)).toBe(-0.7);
    expect(dragValue(0.337,gain)).toBe(0.35);
    const reached=new Set(Array.from({length:1401},(_,i)=>dragValue(-1.5+i/1000,loss)));
    expect(reached.size).toBe(29);
    for(const value of reached)expect(Number.isInteger(Math.round(value*1000)/50)).toBe(true);
  });

  it('stays inside the slider and works without stops',()=>{
    expect(dragValue(-9,loss)).toBe(-1.5);
    expect(dragValue(9,loss)).toBe(-0.1);
    expect(dragValue(3.4,{min:0,max:10,step:1})).toBe(3);
  });

  it('takes the nearer stop when two are in reach',()=>{
    expect(dragValue(0.4,{min:0,max:1,step:0.05,stops:[0.25,0.5],reach:0.3})).toBe(0.5);
  });
});

describe('nudgeValue',()=>{
  it('moves an uneven value to the next round one instead of keeping its decimals',()=>{
    expect(nudgeValue(-0.477,1,0.01,-1.5,-0.1)).toBe(-0.47);
    expect(nudgeValue(-0.477,-1,0.01,-1.5,-0.1)).toBe(-0.48);
  });

  it('moves a round value by one whole step and stops at the ends',()=>{
    expect(nudgeValue(-0.5,1,0.01,-1.5,-0.1)).toBe(-0.49);
    expect(nudgeValue(0.29,1,0.01,0.05,0.75)).toBe(0.3);
    expect(nudgeValue(-0.1,1,0.01,-1.5,-0.1)).toBe(-0.1);
    expect(nudgeValue(-1.5,-1,0.01,-1.5,-0.1)).toBe(-1.5);
  });
});
