import type {RingPrompt} from '../../lib/checkIn';
import {Button} from '../ui/Button';

/** The few words inside, and the button's name, which says them too. */
const prompts={goal:{label:'Next goal',name:'Choose next goal'},'check-in':{label:'Check in',name:'Check in'}} as const;

/**
 * The calorie ring once the day waits for a decision: the same drawing and place, closed and soft, around a filled circle
 * that is the button. The whole ring presses it. What came of the goal is the heading's to say.
 */
export function PromptRing({kind,title,onClick}:{kind:NonNullable<RingPrompt>;title:string;onClick:(trigger:HTMLElement)=>void}){
  const {label,name}=prompts[kind];
  return <div className="energy-dial prompt-dial" data-prompt={kind}>
    <h3 className="sr-only">{title}</h3>
    <svg className="energy-ring" viewBox="0 0 120 120" aria-hidden="true">
      <circle className="ring-fill" cx="60" cy="60" r="49.5" pathLength={1} transform="rotate(-90 60 60)"/>
      <g className="prompt-action">
        <circle cx="60" cy="60" r="39"/>
        <text x="60" y="64.4" textAnchor="middle">{label}</text>
      </g>
    </svg>
    <Button presentation="plain" className="energy-flip" aria-label={name} onClick={event=>onClick(event.currentTarget)}/>
  </div>;
}
