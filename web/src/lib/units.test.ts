import {describe,expect,it} from 'vitest';
import {signedWeight,weightChange,signedEnergy,cmFromHeightParts,displayEnergy,displayHeight,displayWeight,heightPartsFromCm,inputAmount,inputEnergy,inputWeight,parseEnergy,parseWeight,unitsFor} from './units';

describe('display units',()=>{
  it('signs changes only when visible in the selected unit',()=>{
    expect(signedWeight(-0.03,'kg')).toBe('0');
    expect(signedWeight(-0.03,'lb')).toBe('−0.1');
    expect(signedWeight(null,'kg')).toBe('—');
    expect(signedEnergy(0.3,'kcal')).toBe('0');
    expect(signedEnergy(0.3,'kj')).toBe('+1');
    expect(signedEnergy(-1200,'kcal')).toBe('−1,200');
  });
  it('gives a change that agrees with the two weights shown beside it',()=>{
    // 1.349… apart, yet shown as 75 and 76.4.
    expect([displayWeight(75,'kg'),displayWeight(76.35,'kg'),weightChange(75,76.35,'kg')]).toEqual(['75','76.4','+1.4']);
    expect(weightChange(80,74.96,'kg')).toBe('−5');
    expect(weightChange(75.01,75.04,'kg')).toBe('0');
    expect(weightChange(75,77.5,'lb')).toBe('+5.6');
  });
  it('defaults old or incomplete settings to metric',()=>{
    expect(unitsFor()).toEqual({weight:'kg',energy:'kcal',height:'cm'});
    expect(unitsFor({weightUnit:'unknown' as never,energyUnit:'unknown' as never,heightUnit:'unknown' as never})).toEqual({weight:'kg',energy:'kcal',height:'cm'});
  });
  it('converts weight and energy inputs back to canonical values',()=>{
    expect(displayWeight(80,'lb',1)).toBe('176.4');
    expect(parseWeight(inputWeight(80,'lb',1),'lb')).toBeCloseTo(80,1);
    expect(displayEnergy(2000,'kj')).toBe('8,368');
    expect(parseEnergy(inputEnergy(2000,'kj'),'kj')).toBeCloseTo(2000,0);
  });
  it('converts feet and inches without changing stored centimetres',()=>{
    const parts=heightPartsFromCm(170);
    expect(parts.feet).toBe(5);expect(parts.inches).toBe(6.9);
    expect(cmFromHeightParts(String(parts.feet),String(parts.inches))).toBeCloseTo(170,0);
    expect(displayHeight(170,'ft-in')).toBe('5 ft 6.9 in');
  });
  it('carries a rounded twelve inches into the next foot',()=>{
    expect(heightPartsFromCm(182.87)).toEqual({feet:6,inches:0});
    expect(displayHeight(182.87,'ft-in')).toBe('6 ft 0 in');
    expect(displayHeight(182.5,'ft-in')).toBe('5 ft 11.9 in');
  });
});

describe('inputAmount',()=>{
  it('hides rescaling noise without inventing a value',()=>{
    expect(inputAmount(78.9473684210526*30.4/100)).toBe(24);
    expect(inputAmount(3.0000000000000004)).toBe(3);
    expect(inputAmount(1.256)).toBe(1.26);
    expect(inputAmount(null)).toBe('');
    expect(inputAmount(Number.NaN)).toBe('');
  });
});
