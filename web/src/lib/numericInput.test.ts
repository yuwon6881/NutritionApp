import {describe,expect,it} from 'vitest';
import {isAllowedNumericKey,isAllowedNumericText,numericInputOptions} from './numericInput';

describe('numericInput',()=>{
  it('derives decimal and negative rules from step, inputMode, and min',()=>{
    expect(numericInputOptions({type:'number',step:'any',min:'0.001'})).toEqual({allowDecimal:true,allowNegative:false});
    expect(numericInputOptions({type:'number',step:'1',min:'0'})).toEqual({allowDecimal:false,allowNegative:false});
    expect(numericInputOptions({type:'number',min:'1'})).toEqual({allowDecimal:false,allowNegative:false});
    expect(numericInputOptions({type:'number',step:'0.1',min:'-5'})).toEqual({allowDecimal:true,allowNegative:true});
    expect(numericInputOptions({type:'number',step:'0.1'})).toEqual({allowDecimal:true,allowNegative:true});
  });

  it('blocks letters, scientific notation, plus, and disallowed punctuation while keeping navigation keys',()=>{
    const nonNegativeDecimal={allowDecimal:true,allowNegative:false};
    for(const key of ['0','9','.','Backspace','Delete','Tab','Enter','ArrowLeft','Unidentified']){
      expect(isAllowedNumericKey(key,nonNegativeDecimal),key).toBe(true);
    }
    for(const key of ['a','Z','e','E','+','-',' ','g',',']){
      expect(isAllowedNumericKey(key,nonNegativeDecimal),key).toBe(false);
    }
    expect(isAllowedNumericKey('.',{allowDecimal:false,allowNegative:false})).toBe(false);
    expect(isAllowedNumericKey('-',{allowDecimal:true,allowNegative:true})).toBe(true);
  });

  it('validates pasted and beforeinput text strictly',()=>{
    const decimal={allowDecimal:true,allowNegative:false};
    const integer={allowDecimal:false,allowNegative:false};
    expect(isAllowedNumericText('12.5',decimal)).toBe(true);
    expect(isAllowedNumericText(' 12.5 ',decimal)).toBe(true);
    expect(isAllowedNumericText('12.',decimal)).toBe(true);
    expect(isAllowedNumericText('12.5g',decimal)).toBe(false);
    expect(isAllowedNumericText('1e3',decimal)).toBe(false);
    expect(isAllowedNumericText('1.2.3',decimal)).toBe(false);
    expect(isAllowedNumericText('-5',decimal)).toBe(false);
    expect(isAllowedNumericText('12',integer)).toBe(true);
    expect(isAllowedNumericText('12.5',integer)).toBe(false);
    expect(isAllowedNumericText('abc',integer)).toBe(false);
  });
});
