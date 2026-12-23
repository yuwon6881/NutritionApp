import type {ReactNode} from 'react';

/** A number set large with its unit small, read out as the one value it is. */
export function Figure({value,unit,className=''}:{value:ReactNode;unit?:string;className?:string}){
  const words=typeof value==='string'&&!/\d|—/.test(value);
  return <span className={`figure ${words?'is-words':''} ${className}`.replace(/\s+/g,' ').trim()}>{value}{unit&&<small> {unit}</small>}</span>;
}

export type FigureItem={label:string;value:ReactNode;unit?:string};

/**
 * The two to four numbers that sum something up, side by side between hairlines: the figure leads
 * and its label sits under it. Nothing here has a box or an icon of its own.
 */
export function FigureRow({items,label,className=''}:{items:readonly FigureItem[];label?:string;className?:string}){
  return <div className="figure-row" role={label?'group':undefined} aria-label={label}>
    <dl className={className||undefined}>{items.map(item=><div key={item.label}>
      <dt>{item.label}</dt>
      <dd><Figure value={item.value} unit={item.unit}/></dd>
    </div>)}</dl>
  </div>;
}
