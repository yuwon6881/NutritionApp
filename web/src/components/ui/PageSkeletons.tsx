import {DashboardSkeleton,FoodDaySkeleton,SkeletonBlock} from './Skeleton';
import './page-skeletons.css';

export type SkeletonPage='today'|'food'|'coach'|'settings'|'detail';

/** The page's own name is known before its data, so it stands in place at once instead of as a block. */
const SkeletonTitle=({children}:{children:string})=><h1 aria-hidden="true">{children}</h1>;

const lines=(count:number)=>Array.from({length:count},(_,index)=>index);
const VALUE_WIDTHS=['34%','52%','28%','36%','44%'];

function FoodLogSkeleton(){
  return <div className="food-log-page">
    <div className="page-heading"><SkeletonTitle>Food Log</SkeletonTitle><SkeletonBlock width={174} height={44} radius={12}/></div>
    <SkeletonBlock width={128} height={18} className="page-skeleton-date"/>
    <div className="page-skeleton-strip" aria-hidden="true">{lines(7).map(index=><SkeletonBlock key={index} width={56} height={78} radius={14}/>)}</div>
    <FoodDaySkeleton label="Loading diary…"/>
  </div>;
}

/** Figures in a row, each a value over its name. */
const FigureBlocks=({count}:{count:number})=><div className="page-skeleton-figures" style={{gridTemplateColumns:`repeat(${count},minmax(0,1fr))`}}>
  {lines(count).map(index=><div key={index}><SkeletonBlock width="56%" height={24}/><SkeletonBlock width="40%" height={12}/></div>)}
</div>;

function CoachSkeleton(){
  return <div className="page-skeleton-stack" aria-hidden="true">
    <div className="page-heading"><SkeletonTitle>Coach</SkeletonTitle></div>
    <SkeletonBlock height={50} radius={16} className="page-skeleton-tabs"/>
    <div className="panel page-skeleton-card">
      <div className="page-skeleton-line"><div className="page-skeleton-copy"><SkeletonBlock width={132} height={24}/><SkeletonBlock width={190} height={13}/></div><SkeletonBlock width={112} height={44} radius={999}/></div>
      <SkeletonBlock height={10} radius={999}/>
      <FigureBlocks count={2}/>
    </div>
    <div className="panel page-skeleton-card">
      <SkeletonBlock width={128} height={20}/>
      <SkeletonBlock width={150} height={42}/>
      <SkeletonBlock height={10} radius={999}/>
      <FigureBlocks count={3}/>
    </div>
    <div className="panel page-skeleton-card">
      <SkeletonBlock width={112} height={20}/>
      <div className="page-skeleton-rows">{VALUE_WIDTHS.map((width,index)=><div key={index} className="page-skeleton-line"><SkeletonBlock width={64} height={14}/><SkeletonBlock width={width} height={14}/></div>)}</div>
    </div>
  </div>;
}

function SettingsSkeleton(){
  return <div className="settings-page" aria-hidden="true">
    <div className="page-heading"><SkeletonTitle>Settings</SkeletonTitle></div>
    <div className="panel page-skeleton-account"><SkeletonBlock width={44} height={44} radius={999}/><div className="page-skeleton-copy"><SkeletonBlock width={116} height={16}/><SkeletonBlock width={92} height={12}/></div><SkeletonBlock width={108} height={44} radius={999}/></div>
    <div className="page-skeleton-settings">
      <div className="page-skeleton-menu">{VALUE_WIDTHS.map((width,index)=><div key={index} className="page-skeleton-line"><SkeletonBlock width={20} height={20} radius={6}/><div className="page-skeleton-copy"><SkeletonBlock width={width} height={15}/><SkeletonBlock width="66%" height={12}/></div></div>)}</div>
      <div className="page-skeleton-section"><SkeletonBlock width={104} height={22}/><div className="panel page-skeleton-card"><div className="page-skeleton-rows">{lines(4).map(index=><div key={index} className="page-skeleton-line"><SkeletonBlock width={96} height={15}/><SkeletonBlock width={132} height={44} radius={14}/></div>)}</div></div></div>
    </div>
  </div>;
}

/** A page behind a Dashboard tile: its way back, its title and one card. */
function DetailSkeleton(){
  return <div className="page-skeleton-stack" aria-hidden="true">
    <div className="page-heading"><div><SkeletonBlock width={132} height={14}/><SkeletonBlock width={148} height={30} className="page-skeleton-title"/></div></div>
    <div className="panel page-skeleton-card"><SkeletonBlock width={132} height={22}/><FigureBlocks count={3}/><SkeletonBlock height={220} radius={12}/></div>
  </div>;
}

/**
 * A placeholder shaped like the page that is opening, so content lands where its outline was
 * instead of every page flashing the Dashboard's shape first.
 */
export function PageSkeleton({page,label}:{page:SkeletonPage;label:string}){
  if(page==='today')return <DashboardSkeleton label={label}/>;
  return <div className="page-skeleton" aria-busy="true">
    <p className="sr-only" role="status">{label}</p>
    {page==='food'?<FoodLogSkeleton/>:page==='coach'?<CoachSkeleton/>:page==='detail'?<DetailSkeleton/>:<SettingsSkeleton/>}
  </div>;
}
