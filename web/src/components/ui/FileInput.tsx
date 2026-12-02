import {FieldFrame} from './Form';
import {useId, useRef, useState, useEffect, type ChangeEvent, type DragEvent, type InputHTMLAttributes} from 'react';
import {UploadCloud, FileImage, Images, X} from 'lucide-react';
import {Button} from './Button';
import {backCoordinator} from '../../lib/appHistory';

export interface FileInputProps {
  label: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  accept?: string;
  capture?: InputHTMLAttributes<HTMLInputElement>['capture'];
  disabled?: boolean;
  required?: boolean;
  hint?: string;
  validate?:()=>string|undefined;
  id?: string;
  name?: string;
  className?: string;
  /** The size photos are compressed to on this device before upload. */
  maxSizeLabel?: string;
  /** When supplied, display the file the caller successfully prepared. */
  fileName?: string;
  /**
   * With `capture`, Android opens the camera directly and offers no library.
   * This adds a gallery choice so an earlier photo can still be used.
   */
  libraryOption?: boolean;
  hideFormat?: boolean;
}

export function FileInput({
  label,
  onChange,
  accept = 'image/*',
  capture,
  disabled = false,
  required = false,
  hint,
  validate,
  id: idProp,
  name: nameProp,
  className = '',
  maxSizeLabel = '750 KB',
  fileName,
  libraryOption = false,
  hideFormat = false,
}: FileInputProps) {
  const generatedId = useId();
  const id = idProp ?? generatedId;
  const name = nameProp ?? idProp ?? id;
  const inputRef = useRef<HTMLInputElement>(null);
  const [pickedFileName, setSelectedFileName] = useState<string>('');
  const selectedFileName = fileName ?? pickedFileName;
  const [isDragging, setIsDragging] = useState(false);
  // Phones have no drag and drop; offer the camera or library instead.
  const touchFirst = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

  const cameraActiveRef = useRef(false);
  const unregisterCameraBack = useRef<(() => void) | null>(null);

  const disarmCameraGuard = () => {
    cameraActiveRef.current = false;
    if (unregisterCameraBack.current) {
      unregisterCameraBack.current();
      unregisterCameraBack.current = null;
    }
  };

  const armCameraGuard = () => {
    if (cameraActiveRef.current || !touchFirst || typeof window === 'undefined') return;
    cameraActiveRef.current = true;
    unregisterCameraBack.current = backCoordinator().register(() => {
      disarmCameraGuard();
    });
    const onFocus = () => {
      window.setTimeout(disarmCameraGuard, 350);
    };
    window.addEventListener('focus', onFocus, { once: true });
  };

  useEffect(() => {
    return () => {
      disarmCameraGuard();
    };
  }, []);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const onCancel = (e: Event) => {
      e.stopPropagation();
      disarmCameraGuard();
    };
    input.addEventListener('cancel', onCancel);
    return () => input.removeEventListener('cancel', onCancel);
  }, []);

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    disarmCameraGuard();
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFileName(file.name);
    }
    onChange(e);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!disabled) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled) return;
    const files = e.dataTransfer.files;
    if (files && files.length > 0 && inputRef.current) {
      inputRef.current.files = files;
      setSelectedFileName(files[0].name);
      // Trigger change event
      const event = new Event('change', {bubbles: true});
      inputRef.current.dispatchEvent(event);
    }
  };

  // One input keeps one validation target; capture is lifted only while the chooser opens.
  const chooseFromLibrary = () => {
    const input = inputRef.current;
    if (!input || disabled) return;
    armCameraGuard();
    input.removeAttribute('capture');
    try { input.click(); } finally { if (capture) input.setAttribute('capture', String(capture)); }
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (inputRef.current) {
      inputRef.current.value = '';
      setSelectedFileName('');
      inputRef.current.dispatchEvent(new Event('change',{bubbles:true}));
    }
  };

  return (
    <FieldFrame label={label} validate={validate} className={`field file-input-field ${className}`.trim()}>
      <label htmlFor={id} className="file-input-label">
        <span>{label}</span>
      </label>

      <div
        className={`custom-file-dropzone ${isDragging ? 'dragging' : ''} ${
          selectedFileName ? 'has-file' : ''
        } ${disabled ? 'disabled' : ''}`}
        onClick={event => {
          // The programmatic file-input click bubbles back through this
          // dropzone. Ignore that second pass so keyboard activation opens one
          // chooser instead of re-entering the outer action.
          if (event.target === inputRef.current) return;
          if (event.target instanceof Element && event.target.closest('button')) return;
          if (!disabled) {
            armCameraGuard();
            inputRef.current?.click();
          }
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        data-validation-focus
        aria-label={`Upload ${label.toLowerCase()}`}
        // The format line inside the drop area describes it unless the caller gives its own hint.
        aria-describedby={hint?`${id}-hint`:selectedFileName||hideFormat?undefined:`${id}-format`}
        role="button"
        tabIndex={disabled ? -1 : 0}
        onKeyDown={e => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            armCameraGuard();
            inputRef.current?.click();
          }
        }}
      >
        {/* Native file input associated with the label so screen readers and Playwright find it */}
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="file"
          accept={accept}
          capture={capture}
          disabled={disabled}
          required={required}
          onChange={handleInputChange}
          className="accessible-native-file"
          tabIndex={-1}
        />

        {selectedFileName ? (
          <div className="file-preview-info">
            <FileImage size={22} className="file-preview-icon" />
            <span className="file-preview-name">{selectedFileName}</span>
            <button
              type="button"
              className="file-clear-btn"
              disabled={disabled}
              onClick={handleClear}
              aria-label="Remove selected file"
            >
              <X size={16} />
            </button>
          </div>
        ) : (
          <div className="dropzone-prompt">
            <UploadCloud size={24} className="dropzone-icon" />
            <span className="dropzone-main-text">{touchFirst ? (capture ? 'Take a photo' : 'Take or choose a photo') : <>Choose a photo<span className="dropzone-drag-text"> or drag & drop</span></>}</span>
            {!hideFormat && <small id={`${id}-format`} className="dropzone-subtext">JPEG or PNG · compressed on this device to {maxSizeLabel} or less</small>}
          </div>
        )}
      </div>

      {libraryOption && capture && touchFirst && (
        <Button type="button" variant="tertiary" size="sm" className="file-input-library" disabled={disabled} onClick={chooseFromLibrary}>
          <Images size={16} aria-hidden="true"/>Choose from gallery
        </Button>
      )}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </FieldFrame>
  );
}
