import {nearDate,number} from './format';

type ConstraintControl={value:string;type?:string;required?:boolean;minLength?:number;maxLength?:number;min?:string;max?:string;step?:string;validity:ValidityState};

const pickedTypes=['date','time','file','radio','select-one','select-multiple'];

/** A label as it reads inside a sentence: "Starting weight (kg)" becomes "starting weight". */
function nameInSentence(label:string):string {
  const name=label.replace(/\s*\([^)]*\)$/,'').replace(/\?$/,'');
  return /^[A-Z]{2}/.test(name)?name:name.charAt(0).toLowerCase()+name.slice(1);
}

/** A limit with the unit its label names: "80 cm", "99.9%", "20,000 kcal". */
function limit(value:string|undefined,label:string):string {
  const unit=/\((kg|lb|g|ml|cm|in|feet|inches|kcal|kJ|%)\)$/.exec(label)?.[1];
  return number(Number(value),3)+(unit?(unit==='%'?'':' ')+unit:'');
}

/**
 * Application copy; never read the browser's localized validationMessage. `missing` is the sentence for an
 * answer that was left out, where one made from the label would not read like one.
 */
export function constraintMessage(control:ConstraintControl,label:string,missing?:string):string {
  const {value,validity}=control;
  if(validity.badInput)return control.type==='date'?'Choose a valid date.':control.type==='time'?'Choose a valid time.':'Enter a valid number.';
  if(validity.valueMissing||(control.required&&control.type!=='password'&&!value.trim()))
    return missing??`${pickedTypes.includes(control.type??'')?'Choose':'Enter'} ${nameInSentence(label)}.`;
  if(!value)return '';
  if(control.minLength!=null&&control.minLength>0&&value.length<control.minLength)return `Use at least ${control.minLength} characters.`;
  if(control.maxLength!=null&&control.maxLength>=0&&value.length>control.maxLength)return `Use no more than ${number(control.maxLength)} characters.`;
  if(validity.rangeUnderflow){
    if(control.type==='date')return `Choose ${nearDate(control.min??'')} or later.`;
    // The least a quantity can be is a technical floor; what it means is "more than nothing".
    return Number(control.min)>0&&Number(control.min)<.01?'Enter more than 0.':`Enter ${limit(control.min,label)} or more.`;
  }
  if(validity.rangeOverflow)return control.type==='date'?`Choose ${nearDate(control.max??'')} or earlier.`:`Enter ${limit(control.max,label)} or less.`;
  if(validity.stepMismatch){
    const places=(control.step??'').split('.')[1]?.length??0;
    return places?`Use up to ${places} decimal ${places===1?'place':'places'}.`:'Enter a whole number.';
  }
  if(validity.typeMismatch)return control.type==='email'?'Enter a valid email address.':'Enter a valid value.';
  if(validity.patternMismatch)return 'Use the requested format.';
  return validity.valid?'':'Check this value.';
}
