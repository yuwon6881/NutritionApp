import type {ReactNode} from 'react';
import type {LucideIcon} from 'lucide-react';
import './capture-prompt.css';

/** What a camera step asks for, in one form for barcode, meal and label: a plain icon, the request, and a line only where it helps. */
export function CapturePrompt({icon:Icon,title,hint,children}:{icon:LucideIcon;title:string;hint?:string;children?:ReactNode}){
  return <div className="capture-prompt">
    <Icon size={28} strokeWidth={1.5} aria-hidden="true"/>
    <strong>{title}</strong>
    {hint&&<p>{hint}</p>}
    {children}
  </div>;
}
