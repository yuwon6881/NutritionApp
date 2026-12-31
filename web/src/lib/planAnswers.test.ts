import {describe,expect,it} from 'vitest';
import type {ProfileDraft,UnitPreferences} from '../types';
import {planAnswers} from './planAnswers';

const units:UnitPreferences={weight:'kg',energy:'kcal',height:'cm'};
const cut={weightKg:74.8,heightCm:180,activity:1.65,activityLevel:'cardio_lifting',resistanceTraining:true,goal:'lose',goalRatePercent:-.5,phaseMode:'weight',targetWeightKg:70,durationWeeks:null} as ProfileDraft;
const answers=(change:Partial<ProfileDraft>={},rest:Partial<Parameters<typeof planAnswers>[0]>={})=>
  planAnswers({profile:{...cut,...change},weightKg:74.8,age:30,macroLabel:'Balanced',dailyCalories:Array(7).fill(2100),units,...rest});

describe('what each step of a plan is set to',()=>{
  it('names every choice in a few words',()=>{
    expect(answers()).toMatchObject({activity:'Cardio & lifting',goal:'Fat loss',target:'70 kg','goal-details':'70 kg',pace:'0.4 kg a week',macros:'Balanced',distribution:'Same every day'});
    expect(answers().body).toMatch(/^74\.8 kg · 180 cm · 30 yrs$/);
  });

  it('gives a timed goal its length, and a held weight both',()=>{
    expect(answers({phaseMode:'duration',durationWeeks:8})).toMatchObject({'goal-details':'8 weeks',target:'70 kg'});
    expect(answers({goal:'maintain',phaseMode:'duration',durationWeeks:1,targetWeightKg:72})).toMatchObject({'goal-details':'72 kg · 1 week',pace:''});
    expect(answers({goal:'maintain',phaseMode:'open',targetWeightKg:null})['goal-details']).toBe('');
  });

  it('leaves out what is not chosen or not known yet',()=>{
    expect(answers({goal:'',targetWeightKg:70})).toMatchObject({goal:'',target:'','goal-details':'',pace:''});
    expect(answers({weightKg:0,heightCm:0},{age:null}).body).toBe('');
    expect(answers({},{dailyCalories:[2000,2000,2000,2000,2000,2400,2400]}).distribution).toBe('');
  });
});
