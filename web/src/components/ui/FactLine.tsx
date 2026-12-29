import {Fragment} from 'react';

/** Short facts joined by middle dots ("68 kg · 174 cm"). A line breaks between two facts, never inside one that fits. */
export function FactLine({text}:{text:string}){
  const facts=text.split(' · ');
  return <>{facts.map((fact,index)=><Fragment key={index}>
    {index>0&&' '}
    <span className="fact">{index<facts.length-1?`${fact} ·`:fact}</span>
  </Fragment>)}</>;
}
