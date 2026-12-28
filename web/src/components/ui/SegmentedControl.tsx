import {useId,type ReactNode} from 'react';
import {Button,type ButtonSize} from './Button';
import {SelectionIndicator} from './Motion';

export type SegmentOption<T extends string>={value:T;label:ReactNode;disabled?:boolean;ariaLabel?:string};

/**
 * Short choices share a row; longer sets scroll without wrapping on compact screens. `quiet` is for a
 * switch that sits over the figures it changes: no well behind it, one soft pill on the choice.
 */
export function SegmentedControl<T extends string>({label,value,options,onChange,size='md',className='',layout:requestedLayout,quiet=false,id}:{
  label:string;
  value:T;
  options:readonly SegmentOption<T>[];
  onChange:(value:T)=>void;
  size?:ButtonSize;
  className?:string;
  layout?:'equal'|'scroll';
  quiet?:boolean;
  id?:string;
}){
  const generatedId=useId();
  const prefix=id??generatedId;
  const layout=quiet?'scroll':requestedLayout??(options.length<=3?'equal':'scroll');
  const moveFocus=(index:number,absolute=false)=>{
    const enabled=options.filter(option=>!option.disabled);
    const current=Math.max(0,enabled.findIndex(option=>option.value===value));
    const next=enabled[(absolute?index:current+index+enabled.length)%enabled.length];
    if(next){onChange(next.value);window.requestAnimationFrame(()=>document.getElementById(`${prefix}-${next.value}`)?.focus());}
    else if(enabled[current])onChange(enabled[current].value);
  };
  return <SelectionIndicator id={id} active={value} className={`segmented-control${quiet?' is-quiet':''} ${className}`.trim()} dataLayout={layout} role="group" ariaLabel={label}
    style={layout==='equal'?{gridTemplateColumns:`repeat(${options.length}, minmax(max-content, 1fr))`}:undefined}>
    {options.map(option=><Button key={option.value} id={`${prefix}-${option.value}`} data-selection-key={option.value} type="button" size={size}
      className={value===option.value?'segment-active':undefined}
      variant="secondary" aria-pressed={value===option.value}
      aria-label={option.ariaLabel}
      disabled={option.disabled} onClick={()=>onChange(option.value)}
      onKeyDown={event=>{
        if(event.key==='ArrowRight'||event.key==='ArrowDown'){event.preventDefault();moveFocus(1);}
        else if(event.key==='ArrowLeft'||event.key==='ArrowUp'){event.preventDefault();moveFocus(-1);}
        else if(event.key==='Home'){event.preventDefault();moveFocus(0,true);}
        else if(event.key==='End'){event.preventDefault();moveFocus(enabledLength(options),true);}
      }}>{option.label}</Button>)}
  </SelectionIndicator>;
}

function enabledLength<T extends string>(options:readonly SegmentOption<T>[]){
  return options.filter(option=>!option.disabled).length-1;
}
