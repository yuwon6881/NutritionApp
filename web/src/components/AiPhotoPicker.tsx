import {useState} from 'react';
import {Camera, ImagePlus, LoaderCircle} from 'lucide-react';
import {CapturePrompt} from './CapturePrompt';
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

// The no-break spaces keep each tip whole when a narrow phone needs two lines.
const asks={
  photo:{title:'Add a photo of your meal',hint:'Whole plate, good\u00a0light, a\u00a0fork for scale.'},
  label:{title:'Add a photo of the label',hint:'Whole table, flat, without\u00a0glare.'},
} as const;

/**
 * The empty state of the photo and label modes. It has the shape of the photo that will take its place.
 * On phones a tap on it opens the camera, as the button under it does; on desktop it is where to drop a file.
 */
export function AiPhotoPicker({mode,isMobile,pending,preparing,onCamera,onGallery,onFile}:Props){
  const [dragging,setDragging]=useState(false);
  const status=preparing&&<p className="ai-form-hint" role="status"><LoaderCircle size={16} className="spin-icon" aria-hidden="true"/><span>Preparing photo…</span></p>;
  if(isMobile)return <div className="ai-capture" data-validation-focus onClick={pending?undefined:onCamera}>
    <CapturePrompt icon={Camera} {...asks[mode]}>{status}</CapturePrompt>
  </div>;
  return <div
    className={`ai-capture ai-capture-drop${dragging?' dragging':''}${pending?' disabled':''}`}
    data-validation-focus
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
    <CapturePrompt icon={ImagePlus} {...asks[mode]}>
      {status}
      <span className="capture-prompt-action ai-capture-choose">{dragging?'Drop to use this photo':'Choose a photo'}</span>
      <small>or drag &amp; drop</small>
    </CapturePrompt>
  </div>;
}

/** Take or upload, side by side. In the action row while a photo is the next thing to do. */
export function AiCaptureButtons({pending,primary,onCamera,onGallery}:{pending:boolean;primary:boolean;onCamera:()=>void;onGallery:()=>void}){
  return <>
    <Button type="button" variant="secondary" disabled={pending} onClick={onGallery}>Upload photo</Button>
    <Button type="button" variant={primary?'primary':'secondary'} disabled={pending} onClick={onCamera}>Take photo</Button>
  </>;
}
