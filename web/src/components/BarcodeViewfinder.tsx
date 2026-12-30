import {forwardRef} from 'react';

/**
 * The window to hold a barcode in, shared by the in-page camera and the Android scanner overlay. Its
 * wide shape says which way to hold the pack; QR codes are still read anywhere inside it.
 */
export const BarcodeViewfinder=forwardRef<HTMLDivElement>(function BarcodeViewfinder(_,ref){
  return <div ref={ref} className="barcode-frame" aria-hidden="true"/>;
});
