import {useState, type CSSProperties} from 'react';
import {Camera, Images, UploadCloud, X} from 'lucide-react';
import {Button} from './ui/Button';
import {useLingering} from './ui/useLingering';
import './ai-photo-scene.css';

/**
 * The chosen photo. A label is shown whole, so its table is never cropped out of the preview.
 *
 * While an answer is awaited the photo is set down as a print on its own blurred colours and one soft
 * light circles behind it. Nothing is drawn over the picture, because the app does not know what the AI
 * has found or how far it is. `AiProgress` carries the words; here they are only announced.
 */
export function AiPhotoPreview({photo,mode,busy,pending,isMobile,onCamera,onGallery,onClear}:{
  photo:string;
  mode:'photo'|'label';
  busy:boolean;
  pending:boolean;
  isMobile:boolean;
  onCamera:()=>void;
  onGallery:()=>void;
  onClear?:()=>void;
}){
  const label=mode==='label';
  const src=`data:image/jpeg;base64,${photo}`;
  // The light stays until the print has grown back over it, so a failed or stopped request never blinks.
  const lit=useLingering(busy)||busy;
  // A label keeps its own shape, so its print is cut to the picture and not to the frame.
  const [shape,setShape]=useState<{src:string;ratio:number}|null>(null);
  const ratio=label&&shape?.src===src?shape.ratio:null;
  return <figure className={`ai-photo-preview${busy?' is-waiting':''}`} data-mode={mode}>
    <span className="ai-photo-backdrop" style={{backgroundImage:`url("${src}")`}} aria-hidden="true"/>
    {lit&&<span className="ai-photo-light" data-photo-light aria-hidden="true"><i/><i/></span>}
    <span className="ai-photo-print" data-fitted={ratio?'':undefined} style={ratio?{'--photo-ratio':ratio} as CSSProperties:undefined}>
      {lit&&<span className="ai-photo-rim" aria-hidden="true"><i/><i/></span>}
      <img src={src} alt={label?'Selected nutrition label photo':'Selected meal photo'} onLoad={event=>{
        const {naturalWidth,naturalHeight}=event.currentTarget;
        if(naturalWidth&&naturalHeight)setShape({src,ratio:naturalWidth/naturalHeight});
      }}/>
    </span>
    {busy&&<span className="sr-only" role="status">{label?'Reading the label…':'Estimating your meal…'}</span>}
    {!busy&&<div className="ai-photo-preview-bar">
      {isMobile?<>
        <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={onCamera}><Camera size={16} aria-hidden="true"/><span>Retake</span></Button>
        <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={onGallery}><Images size={16} aria-hidden="true"/><span>Replace</span></Button>
      </>:<Button type="button" variant="secondary" size="sm" disabled={pending} onClick={onGallery}><UploadCloud size={16} aria-hidden="true"/><span>Change photo</span></Button>}
      {onClear&&<Button type="button" variant="secondary" size="icon" className="ai-photo-remove" disabled={pending} onClick={onClear} aria-label="Remove photo" title="Remove photo"><X size={17} aria-hidden="true"/></Button>}
    </div>}
  </figure>;
}
