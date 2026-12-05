import {describe,it,expect} from 'vitest';
import {calculateResting,calculateLivePace,calculateDefaultPace,carbsBlockedMessage,getPaceStatus} from './coachCalc';

const base={
  age:30,
  dateOfBirth:null as string|null,
  heightCm:170,
  weightKg:81,
  sex:'female' as const,
  activity:1.4,
  goal:'lose' as const,
  maintenance:2500 as number|null,
  proteinGrams:null,
  resistanceTraining:false,
  pregnancyOrBreastfeeding:false,
  medicalNutrition:false,
  timeZone:'Asia/Kuala_Lumpur',
  phaseMode:'open' as const,
  durationWeeks:8,
  phaseStart:null,
  targetWeightKg:null,
  phaseStartWeightKg:null,
  energyAdjustmentPercent:20,
};

describe('coachCalc', ()=>{
  it('preserves weight-based grams instead of converting rounded default shares back to grams',()=>{
    const pace=calculateDefaultPace({...base,weightKg:66.5,goalRatePercent:-0.5,
      proteinPercent:40,carbsPercent:35,fatPercent:25,proteinGrams:180},2240);
    expect(pace.target).toBe(1874);
    expect(pace.protein).toBe(106);
    expect(pace.carbs).toBe(222);
    expect(pace.fat).toBe(62.5);
    expect(pace.split).toEqual({protein:23,carbs:47,fat:30});
    const lifting=calculateDefaultPace({...base,weightKg:66.5,goalRatePercent:-0.5,resistanceTraining:true},2240);
    expect(lifting.protein).toBe(133);
    expect(lifting.carbs).toBe(195);
    expect(lifting.split).toEqual({protein:28,carbs:42,fat:30});
  });
  it('calculates resting energy expenditure according to Mifflin-St Jeor', ()=>{
    // Male: 10*80 + 6.25*180 - 5*30 + 5 = 800 + 1125 - 150 + 5 = 1780
    expect(calculateResting({age:30,heightCm:180,weightKg:80,sex:'male'})).toBe(1780);
    // Female: 10*60 + 6.25*165 - 5*28 - 161 = 600 + 1031.25 - 140 - 161 = 1330.25
    expect(calculateResting({age:28,heightCm:165,weightKg:60,sex:'female'})).toBe(1330.25);
  });

  it('calculates live pace targets with safety floors and 25 kcal rounding', ()=>{
    const pace=calculateLivePace(base,20);
    expect(pace.expenditure).toBe(2500);
    expect(pace.target).toBe(2000);
    expect(pace.change).toBe(-500);
  });

  it('derives age from a stored date of birth so the equation follows the calendar', ()=>{
    const shared={...base,age:0,goal:'maintain' as const,maintenance:null,energyAdjustmentPercent:0};
    const young=calculateLivePace({...shared,dateOfBirth:'1996-01-01'},undefined,undefined,'2026-01-01');
    const older=calculateLivePace({...shared,dateOfBirth:'1986-01-01'},undefined,undefined,'2026-01-01');
    expect(young.resting-older.resting).toBe(50);
  });

  it('uses a stored macro split instead of the coach default', ()=>{
    const pace=calculateLivePace({...base,goal:'maintain',maintenance:2000,energyAdjustmentPercent:0,
      proteinPercent:25,carbsPercent:5,fatPercent:70});
    expect(pace.target).toBe(2000);
    expect(pace.protein).toBe(125);
    expect(pace.carbs).toBe(25);
    expect(pace.fat).toBe(155.6);
    expect(pace.split).toEqual({protein:25,carbs:5,fat:70});
  });

  it('calculates explicit slider pace directly without 25% hard clamp', ()=>{
    const pace=calculateLivePace({...base,weightKg:65,maintenance:2263,goal:'lose',goalRatePercent:-0.95});
    expect(pace.expenditure).toBe(2263);
    // A selected pace sets the target to the nearest kcal: 2263 − 679.25.
    expect(pace.target).toBe(1584);
    expect(pace.isFloored).toBe(false);
    expect(pace.rawChange).toBe(-679);

    const steeper=calculateLivePace({...base,weightKg:65,maintenance:2263,goal:'lose',goalRatePercent:-1.0});
    expect(steeper.target).toBe(1548);
  });

  it('gives lifters 2.0 g/kg protein on every goal and others 1.6 g/kg', ()=>{
    const protein=(goal:'lose'|'gain'|'maintain',lifts:boolean)=>
      calculateDefaultPace({...base,weightKg:66.5,goal,goalRatePercent:goal==='lose'?-0.5:goal==='gain'?0.25:0,resistanceTraining:lifts},2240).protein;
    expect(protein('gain',true)).toBe(133);
    expect(protein('maintain',true)).toBe(133);
    expect(protein('lose',true)).toBe(133);
    expect(protein('gain',false)).toBe(106);
  });

  it('moves the target by about one kcal per 0.001% slider step', ()=>{
    const at=(rate:number)=>calculateLivePace({...base,weightKg:66,maintenance:2229,goal:'gain',goalRatePercent:rate}).target;
    // 66 kg: one 0.001% step is 0.73 kcal, so consecutive steps move the target by 0 or 1 kcal.
    expect(at(0.25)).toBe(2411);
    expect(at(0.252)).toBe(2412);
    expect(at(0.3)-at(0.25)).toBe(36);
  });

  it('preserves conservative safety floors when no explicit pace rate is set', ()=>{
    const floored=calculateLivePace({...base,maintenance:2000,goal:'lose',goalRatePercent:null,energyAdjustmentPercent:30});
    expect(floored.expenditure).toBe(2000);
    expect(floored.target).toBe(1500);
    expect(floored.isFloored).toBe(true);
    expect(floored.change).toBe(-500);
  });

  it('mirrors the server default when neither a pace rate nor an adjustment is stored', ()=>{
    // Server: loss is the smaller of 20% and 0.5% bodyweight a week; gain the smaller of 10% and 0.15%.
    const lose=calculateLivePace({...base,goal:'lose',goalRatePercent:null,energyAdjustmentPercent:null});
    const gain=calculateLivePace({...base,goal:'gain',goalRatePercent:null,energyAdjustmentPercent:null});
    expect(lose.rawChange).toBe(Math.round(-81*.005*7700/7));
    expect(lose.target).toBe(2050);
    expect(gain.rawChange).toBe(Math.round(81*.0015*7700/7));
    expect(gain.target).toBe(2625);
  });

  it('determines pace status and contextual feedback for loss and gain', ()=>{
    expect(getPaceStatus('lose', -0.3, false, 'kcal', 2263, 2050).tone).toBe('gentle');
    expect(getPaceStatus('lose', -0.75, false, 'kcal', 2263, 1725).tone).toBe('recommended');
    expect(getPaceStatus('lose', -0.95, false, 'kcal', 2263, 1575).tone).toBe('recommended');
    expect(getPaceStatus('lose', -1.2, false, 'kcal', 2263, 1400).tone).toBe('aggressive');

    expect(getPaceStatus('gain', 0.05, false).tone).toBe('gentle');
    // Lean-bulk guidance (Iraki et al. 2019; Helms) is about 0.25–0.5% bodyweight a week.
    expect(getPaceStatus('gain', 0.15, false).label).toBe('Conservative');
    expect(getPaceStatus('gain', 0.15, false).tone).toBe('gentle');
    expect(getPaceStatus('gain', 0.25, false).tone).toBe('recommended');
    expect(getPaceStatus('gain', 0.4, false).tone).toBe('recommended');
    expect(getPaceStatus('gain', 0.5, false).tone).toBe('recommended');
    expect(getPaceStatus('gain', 0.55, false).tone).toBe('aggressive');
  });

  it('flags carbsBlocked when protein and fat exceed the calorie target', ()=>{
    // High protein override on a very low calorie target should trigger the block
    const pace=calculateLivePace({...base,maintenance:1200,goal:'maintain',energyAdjustmentPercent:0,proteinGrams:300});
    // protein*4 = 1200, fat*9 = 1200*0.3 = 360, total 1560 > 1200 target
    expect(pace.carbsBlocked).toBe(true);
    expect(pace.carbs).toBe(0);
  });

  it('names the protein override only when one was set',()=>{
    expect(carbsBlockedMessage({proteinGrams:300})).toBe('Protein and fat exceed the calorie target. Review your protein override.');
    const automatic=carbsBlockedMessage({proteinGrams:null});
    expect(automatic).not.toContain('override');
    expect(automatic).toContain('body weight');
  });

  it('does not flag carbsBlocked under normal conditions', ()=>{
    const pace=calculateLivePace(base,20);
    expect(pace.carbsBlocked).toBe(false);
    expect(pace.carbs).toBeGreaterThan(0);
  });

  it('does not flag carbsBlocked at the boundary where remaining carb calories are exactly zero', ()=>{
    // Target 1100 kcal with explicit pace: 192.5g protein = 770 kcal, default 30% fat = 330 kcal, remaining = 0 kcal
    const pace=calculateLivePace({...base,maintenance:1100,goal:'maintain',goalRatePercent:0,proteinGrams:192.5});
    expect(pace.target).toBe(1100);
    expect(pace.carbsBlocked).toBe(false);
    expect(pace.carbs).toBe(0);
  });
});
it.each([[75.6,2500],[76,2375],[74,2622],[null,2500]])('previews maintenance for a trend of %s kg', (trend,target)=>{
  const profile={...base,goal:'maintain' as const,targetWeightKg:75,goalRatePercent:0,maintenance:2500};
  expect(calculateLivePace(profile,undefined,undefined,undefined,trend).target).toBe(target);
});
