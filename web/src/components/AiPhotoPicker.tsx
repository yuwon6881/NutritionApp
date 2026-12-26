import {useState} from 'react';
import {Camera, Focus, Images, LoaderCircle, Maximize, ScanText, Sun, SunDim, UploadCloud, Utensils} from 'lucide-react';
import {Button} from './ui/Button';

type Props={
  mode:'photo'|'label';
  isMobile:boolean;
  pending:boolean;
  preparing:boolean;
  onCamera:()=>void;
  onGallery:()=>void;
  onFile:(file:File)=>void;
};

const guides={
  photo:{icon:Camera,title:'Add a photo of your meal',hint:'Only what the photo shows is counted.',
    tips:[[Sun,'Good light'],[Maximize,'Whole plate'],[Utensils,'Fork for scale']]},
  label:{icon:ScanText,title:'Add a photo of the label',hint:'The values are read from its nutrition table.',
    tips:[[Maximize,'Whole table'],[Focus,'Flat and sharp'],[SunDim,'No glare']]},
} as const;

/**
 * The empty state of the photo and label modes: one quiet icon, what to add, and what makes a photo work.
 * On phones a tap on it opens the camera, as the button under it does; on desktop it is where to drop a file.
 */
export function AiPhotoPicker({mode,isMobile,pending,preparing,onCamera,onGallery,onFile}:Props){
  const [dragging,setDragging]=useState(false);
  const {icon:Icon,title,hint,tips}=guides[mode];
  const body=<>
    <span className="ai-capture-icon" aria-hidden="true"><Icon size={26} strokeWidth={1.75}/></span>
    <strong>{title}</strong>
    <p>{hint}</p>
    <ul className="ai-capture-tips">{tips.map(([Tip,label])=><li key={label}><Tip size={18} strokeWidth={1.75} aria-hidden="true"/>{label}</li>)}</ul>
    {preparing&&<p className="ai-form-hint" role="status"><LoaderCircle size={16} className="spin-icon" aria-hidden="true"/><span>Preparing photo…</span></p>}
  </>;
  if(isMobile)return <div className="ai-capture" data-validation-focus onClick={pending?undefined:onCamera}>{body}</div>;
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
