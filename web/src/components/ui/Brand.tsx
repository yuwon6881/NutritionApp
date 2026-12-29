/**
 * The application mark: a salad bowl, the same drawing and colours as the home-screen icon. The geometry
 * matches scripts/generate-icons.mjs; the colours are in index.css.
 */
export function Brand({size=27,className=''}:{size?:number;className?:string}){
  return (
    <svg
      className={`brand-mark ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 192 192"
      role="img"
      aria-label="Nutrition"
      focusable="false"
    >
      <rect width="192" height="192" rx="43" className="brand-mark-plate"/>
      <path
        d="M44.1 98.63H144.91A50.41 47.85 0 0 1 116.72 141.52V147.33H72.29V141.52A50.41 47.85 0 0 1 44.1 98.63ZM52.64 93.16A21.87 21.87 0 0 1 96.38 93.16ZM101.85 93.16C93.65 67.02 107.32 45.66 139.79 37.97C146.62 64.46 140.64 83.25 124.41 93.16L114.74 93.16L131.86 56.13L127.21 53.98L109.09 93.16Z"
        className="brand-mark-shape"
      />
    </svg>
  );
}
