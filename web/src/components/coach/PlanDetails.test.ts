import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import type {ProfileDraft} from '../../types';
import {PlanDetails} from './PlanDetails';

const profile={goal:'lose',goalRatePercent:-0.5,targetWeightKg:70,weightKg:80,heightCm:178} as ProfileDraft;
const render=(value:Partial<ProfileDraft>={},dailyCalories?:number[])=>renderToStaticMarkup(createElement(PlanDetails,{
  profile:{...profile,...value},weightKg:80,macroLabel:'Balanced',age:30,
  units:{energy:'kcal',weight:'kg',height:'cm'},dailyCalories,onEditStep:()=>{},
}));
const actions=(html:string)=>[...html.matchAll(/aria-label="(Edit [^"]+)"/g)].map(match=>match[1]);

describe('PlanDetails',()=>{
  it('gives every saved input its own edit action',()=>{
    expect(actions(render({},[2000,2000,2000,2000,2000,2000,2000]))).toEqual(['Edit goal','Edit pace','Edit macros','Edit weekly split','Edit body']);
  });

  it('leaves the pace out of a maintenance plan and the split out until a plan is accepted',()=>{
    expect(actions(render({goal:'maintain'}))).toEqual(['Edit goal','Edit macros','Edit body']);
  });

  it('breaks a line between two facts, never inside one',()=>{
    expect(render()).toContain('<span class="fact">80 kg ·</span> <span class="fact">178 cm ·</span> <span class="fact">30 yrs</span>');
  });

  it('gives the pace as weight a week, and as a share only while no weight is known',()=>{
    expect(render()).toContain('0.4 kg a week');
    expect(render()).not.toContain('of body weight');
  });

  it('states the target weight and an even week in words',()=>{
    const html=render({},[2000,2000,2000,2000,2000,2000,2000]);
    expect(html).toContain('to 70 kg');
    expect(html).toContain('Same every day');
  });
});
