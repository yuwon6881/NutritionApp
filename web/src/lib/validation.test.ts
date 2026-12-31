import {expect,it} from 'vitest';
import {constraintMessage} from './validation';
const control=(value:string,flags:Partial<ValidityState>={},extra:Record<string,unknown>={})=>({value,validity:{valid:true,...flags} as ValidityState,...extra});
it('rejects whitespace names but preserves optional unknowns and numeric zero',()=>{
  expect(constraintMessage(control('  ',{},{required:true}),'Food name')).toBe('Enter food name.');
  expect(constraintMessage(control(''),'Protein')).toBe('');
  expect(constraintMessage(control('0',{},{required:true}),'Calories')).toBe('');
});
it('says a missing answer in a sentence, whatever its label looks like',()=>{
  const empty=(type:string)=>control('',{valueMissing:true},{required:true,type});
  expect(constraintMessage(empty('radio'),'Choose one','Choose a goal to continue.')).toBe('Choose a goal to continue.');
  expect(constraintMessage(empty('number'),'What weight do you want to maintain? (kg)','Enter the weight you want to maintain.')).toBe('Enter the weight you want to maintain.');
  expect(constraintMessage(empty('number'),'Starting weight (kg)')).toBe('Enter starting weight.');
  expect(constraintMessage(empty('time'),'Meal time')).toBe('Choose meal time.');
  // The sentence for a missing answer never stands in for another fault.
  expect(constraintMessage(control('79',{rangeUnderflow:true},{min:'80',type:'number'}),'Height (cm)','Enter your height.')).toBe('Enter 80 cm or more.');
});
it('checks programmatically supplied password lengths',()=>{
  expect(constraintMessage(control('short',{},{minLength:12}),'Password')).toBe('Use at least 12 characters.');
});
it('provides application messages for invalid numbers, bounds, steps and dates',()=>{
  expect(constraintMessage(control('',{badInput:true}),'Weight')).toBe('Enter a valid number.');
  expect(constraintMessage(control('10',{rangeUnderflow:true},{min:'20'}),'Weight')).toBe('Enter 20 or more.');
  expect(constraintMessage(control('2027-01-01',{rangeOverflow:true},{type:'date',max:'2024-09-09'}),'Date')).toBe('Choose Sep 9, 2024 or earlier.');
  expect(constraintMessage(control('1999-01-01',{rangeUnderflow:true},{type:'date',min:'2000-01-01'}),'Date')).toBe('Choose Jan 1, 2000 or later.');
  expect(constraintMessage(control('1.5',{stepMismatch:true},{step:'1'}),'Weeks')).toBe('Enter a whole number.');
  expect(constraintMessage(control('70.55',{stepMismatch:true},{step:'0.1'}),'Weight (kg)')).toBe('Use up to 1 decimal place.');
  expect(constraintMessage(control('70.555',{stepMismatch:true},{step:'0.01'}),'Weight (kg)')).toBe('Use up to 2 decimal places.');
});
it('states limits in the unit the label names',()=>{
  const over=(max:string)=>control('1',{rangeOverflow:true},{max,type:'number'});
  expect(constraintMessage(over('20000'),'Calories (kcal)')).toBe('Enter 20,000 kcal or less.');
  expect(constraintMessage(over('99.9'),'Body fat (%)')).toBe('Enter 99.9% or less.');
  expect(constraintMessage(over('8'),'Height (feet)')).toBe('Enter 8 feet or less.');
  expect(constraintMessage(over('100000'),'Cooked yield (grams)')).toBe('Enter 100,000 or less.');
  expect(constraintMessage(control('0',{rangeUnderflow:true},{min:'0.001'}),'Quantity')).toBe('Enter more than 0.');
  expect(constraintMessage(control('0',{rangeUnderflow:true},{min:'0.1'}),'Weight (g)')).toBe('Enter 0.1 g or more.');
});
