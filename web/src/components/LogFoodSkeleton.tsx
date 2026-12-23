import {SkeletonBlock,SkeletonRegion} from './ui/Skeleton';

const ROW_WIDTHS=[{name:'62%',detail:'38%'},{name:'48%',detail:'44%'},{name:'70%',detail:'32%'},{name:'54%',detail:'40%'}];

/**
 * The food picker while its diary date or unfinished batch is still opening: the
 * method switch, the search field, the shortcuts and a short list of food rows, so the dialog keeps its size and
 * the real controls land where their outlines were.
 */
export function LogFoodSkeleton({label}:{label:string}){
  return <SkeletonRegion label={label} className="dialog-step food-selection log-food-skeleton">
    <SkeletonBlock height={58} radius={16}/>
    <SkeletonBlock height={48} radius={14}/>
    <div className="log-food-skeleton-shortcuts" aria-hidden="true">
      <SkeletonBlock width={92} height={15}/>
      <SkeletonBlock width={104} height={15}/>
    </div>
    <div className="log-food-skeleton-list" aria-hidden="true">
      <SkeletonBlock width={124} height={18}/>
      {ROW_WIDTHS.map((row,index)=><div key={index} className="log-food-skeleton-row">
        <div className="log-food-skeleton-copy"><SkeletonBlock width={row.name} height={14}/><SkeletonBlock width={row.detail} height={11}/></div>
        <SkeletonBlock width={44} height={16}/><SkeletonBlock width={40} height={40} radius={999}/>
      </div>)}
    </div>
  </SkeletonRegion>;
}
