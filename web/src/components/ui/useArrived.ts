import {createContext,useContext,useState} from 'react';

/** Set around a card whose code came after the page it stands on. */
export const LateCard=createContext(false);

/**
 * Whether content has taken the place of an outline, as the value of `data-arrived`: it then fades in where the
 * outline stood. Content that was there from the first frame comes in with its page and gets no motion of its own.
 */
export function useArrived(waiting=false):true|undefined{
  const late=useContext(LateCard);
  const [waited]=useState(waiting);
  return !waiting&&(waited||late)?true:undefined;
}
