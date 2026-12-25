import {useState} from 'react';
import {Camera, Images, LoaderCircle, UploadCloud} from 'lucide-react';
import {Button} from './ui/Button';

type Props={
  mode:'photo'|'label';
  isMobile:boolean;
  pending:boolean;
  preparing:boolean;
  onGallery:()=>void;
  onFile:(file:File)=>void;
};

const copy={
  photo:{title:'Show the whole plate',hint:'From above, in good light, with every dish in the frame.'},
  label:{title:'Fit the nutrition table in the frame',hint:'Hold it flat and close enough to read the numbers.'},
};

/** What to aim for, drawn: a plate from above, or a nutrition table. */
function Guide({mode}:{mode:'photo'|'label'}){
  return <span className={`ai-guide ai-guide-${mode}`} aria-hidden="true">
    <i/><i/><i/><i/>
    {mode==='photo'
      ?<svg viewBox="0 0 96 96"><circle cx="48" cy="48" r="40"/><circle cx="48" cy="48" r="28"/><path d="M34 52c2-12 20-16 26-6 5 9-4 18-14 17-7 0-13-4-12-11Z"/></svg>
      :<svg viewBox="0 0 96 96"><rect x="22" y="10" width="52" height="76" rx="6"/><path d="M31 24h34M31 34h34M31 44h22M59 44h6M31 54h18M59 54h6M31 64h22M59 64h6M31 74h14M59 74h6"/></svg>}
  </span>;
}

/** The empty state of the photo and label modes: what to frame, and on desktop where to drop it. */
export function AiPhotoPicker({mode,isMobile,pending,preparing,onGallery,onFile}:Props){
  const [dragging,setDragging]=useState(false);
  const {title,hint}=copy[mode];
  const body=<>
    <Guide mode={mode}/>
    <strong>{title}</strong>
    <p>{hint}</p>
    {preparing&&<p className="ai-form-hint" role="status"><LoaderCircle size={16} className="spin-icon" aria-hidden="true"/><span>Preparing photo…</span></p>}
  </>;
  if(isMobile)return <div className="ai-capture" data-validation-focus>{body}</div>;
  return <div className="ai-capture" data-validation-focus>
    <div
      className={`ai-capture-drop ${dragging?'dragging':''} ${pending?'disabled':''}`}
      role="button"
      tabIndex={pending?-1:0}
      aria-label="Choose a photo or drag & drop"
      onClick={onGallery}
      onDragOver={event=>{event.preventDefault();if(!pending)setDragging(true);}}
      onDragLeave={event=>{event.preventDefault();setDragging(false);}}
      onDrop={event=>{
        event.preventDefault();
        setDragging(false);
        const file=event.dataTransfer.files?.[0];
        if(!pending&&file)onFile(file);
      }}
      onKeyDown={event=>{
        if(event.target!==event.currentTarget)return;
        if(event.key==='Enter'||event.key===' '){event.preventDefault();onGallery();}
      }}
    >
      {body}
      <span className="ai-capture-choose"><UploadCloud size={18} aria-hidden="true"/>{dragging?'Drop to use this photo':'Choose a photo or drag & drop'}</span>
    </div>
  </div>;
}

/** Take or upload, side by side. In the action row while a photo is the next thing to do. */
export function AiCaptureButtons({pending,primary,onCamera,onGallery}:{pending:boolean;primary:boolean;onCamera:()=>void;onGallery:()=>void}){
  return <>
    <Button type="button" variant="secondary" disabled={pending} onClick={onGallery}><Images size={18} aria-hidden="true"/><span>Upload photo</span></Button>
    <Button type="button" variant={primary?'primary':'secondary'} disabled={pending} onClick={onCamera}><Camera size={18} aria-hidden="true"/><span>Take photo</span></Button>
  </>;
}
