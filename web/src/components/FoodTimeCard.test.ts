import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {FoodTimeCard,type FoodTimeCardProps} from './FoodTimeCard';
import type {Entry} from '../types';

const entry={id:'e1',name:'Banana',calories:105,protein:1,carbs:27,fat:0,grams:118,measure:'g',date:'2026-11-16'} as unknown as Entry;

function render(overrides:Partial<FoodTimeCardProps>){
  return renderToStaticMarkup(createElement(FoodTimeCard,{
    entry,energyUnit:'kcal',isSelecting:false,isSelected:false,isMoved:false,isPendingSync:false,
    onToggleSelect:()=>undefined,dragProps:{},...overrides,
  } as FoodTimeCardProps));
}

describe('FoodTimeCard sync indicator',()=>{
  it('shows an icon-only still indicator inside the trailing aside for queued work that is not being sent',()=>{
    const html=render({isPendingSync:true,isSending:false});
    expect(html).toContain('aria-label="Pending sync"');
    expect(html).not.toContain('<span>Pending sync</span>');
    expect(html).not.toContain('sync-label-spinner');
    expect(html).toMatch(/<div class="food-time-card-aside">[\s\S]*class="sync-label"[\s\S]*<\/div>/);
  });

  it('spins only while the queue is actively sending',()=>{
    const html=render({isPendingSync:true,isSending:true});
    expect(html).toContain('sync-label-spinner');
    expect(html).toContain('aria-label="Pending sync"');
    expect(html).not.toContain('<span>Pending sync</span>');
  });

  it('shows nothing once the entry is acknowledged',()=>{
    const html=render({isPendingSync:false,isSending:true});
    expect(html).not.toContain('sync-label');
  });
});
