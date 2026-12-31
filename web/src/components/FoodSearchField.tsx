import type {ComponentProps,ReactNode} from 'react';
import {Search,X} from 'lucide-react';
import {Button} from './ui/Button';
import {Field} from './ui/Field';

/**
 * The search bar over a list of foods: a glass and a prompt in the field, the label kept for assistive technology, and a
 * cross that empties it, ready for the next food.
 */
export function FoodSearchField({id,value,onChange,busy,...props}:Omit<ComponentProps<typeof Field>,'id'|'value'|'onChange'|'className'|'leading'|'insideAction'>&{
  id:string;
  value:string;
  onChange:(value:string)=>void;
  /** Shown before the cross while a search is running. */
  busy?:ReactNode;
}){
  return <Field
    {...props}
    id={id}
    name="query"
    className="field-search"
    autoComplete="off"
    // Brand and dish names are not dictionary words; autocorrect would rewrite the query.
    autoCorrect="off"
    spellCheck={false}
    leading={<Search size={18}/>}
    value={value}
    onChange={event=>onChange(event.target.value)}
    insideAction={value?<>{busy}<Button
      variant="tertiary"
      size="icon"
      className="search-clear"
      aria-label="Clear search"
      // Pressing it must not take focus from the field: a phone's keyboard would close and open again.
      onMouseDown={event=>event.preventDefault()}
      onClick={()=>{onChange('');document.getElementById(id)?.focus();}}
    ><X size={18} aria-hidden="true"/></Button></>:null}
  />;
}
