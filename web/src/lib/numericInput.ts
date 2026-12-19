import type {ClipboardEvent,InputEvent as ReactInputEvent,KeyboardEvent} from 'react';
import {numericInputMode} from './inputMode';

export type NumericInputOptions={allowDecimal:boolean;allowNegative:boolean};

/** Resolves which characters a numeric field accepts, matching its keyboard mode and lower bound. */
export function numericInputOptions({
  type,
  step,
  min,
  inputMode,
}:{
  type?:string;
  step?:string|number;
  min?:string|number;
  inputMode?:string;
}):NumericInputOptions{
  const mode=inputMode??numericInputMode({type,step});
  const minValue=min===undefined||min===''?NaN:Number(min);
  return {
    allowDecimal:mode==='decimal',
    allowNegative:Number.isNaN(minValue)||minValue<0,
  };
}

/** True when a single keystroke (or navigation/control key) is permitted inside a numeric input. */
export function isAllowedNumericKey(key:string,options:NumericInputOptions):boolean{
  if(key.length!==1)return true;
  if(/^\d$/.test(key))return true;
  if(key==='.'&&options.allowDecimal)return true;
  if(key==='-'&&options.allowNegative)return true;
  return false;
}

/** True when inserted or pasted text forms a valid partial numeric value for the field. */
export function isAllowedNumericText(text:string,options:NumericInputOptions):boolean{
  const trimmed=text.trim();
  if(trimmed==='')return true;
  const sign=options.allowNegative?'-?':'';
  const body=options.allowDecimal?'\\d*(?:\\.\\d*)?':'\\d*';
  return new RegExp(`^${sign}${body}$`).test(trimmed);
}

/** Shared keystroke, IME beforeinput, and paste guards for numeric inputs. */
export function numericInputGuards(
  options:NumericInputOptions,
  passthrough?:{
    onKeyDown?:(event:KeyboardEvent<HTMLInputElement>)=>void;
    onBeforeInput?:(event:ReactInputEvent<HTMLInputElement>)=>void;
    onPaste?:(event:ClipboardEvent<HTMLInputElement>)=>void;
  },
){
  return {
    onKeyDown:(event:KeyboardEvent<HTMLInputElement>)=>{
      if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.nativeEvent.isComposing&&!isAllowedNumericKey(event.key,options)){
        event.preventDefault();
        return;
      }
      passthrough?.onKeyDown?.(event);
    },
    onBeforeInput:(event:ReactInputEvent<HTMLInputElement>)=>{
      const native=event.nativeEvent as InputEvent;
      if(!native.isComposing&&native.data&&!isAllowedNumericText(native.data,options)){
        event.preventDefault();
        return;
      }
      passthrough?.onBeforeInput?.(event);
    },
    onPaste:(event:ClipboardEvent<HTMLInputElement>)=>{
      if(!isAllowedNumericText(event.clipboardData.getData('text'),options)){
        event.preventDefault();
        return;
      }
      passthrough?.onPaste?.(event);
    },
  };
}
