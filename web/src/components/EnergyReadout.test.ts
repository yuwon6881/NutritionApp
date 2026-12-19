import {describe,expect,it} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {EnergyReadout} from './EnergyReadout';
import type {ProgressEnergyBucket} from '../types';

const row=(overrides:Partial<ProgressEnergyBucket>):ProgressEnergyBucket=>({
  date:'2026-12-17',
  end:'2026-12-17',
  days:1,
  loggedDays:1,
  balanceDays:1,
  complete:true,
  intake:2475,
  maintenance:2215,
  balance:260,
  ...overrides,
});

const render=(bucket:ProgressEnergyBucket,grouping:'daily'|'weekly'='daily')=>
  renderToStaticMarkup(createElement(EnergyReadout,{id:'r',row:bucket,grouping,energyUnit:'kcal',view:'balance'}));

describe('EnergyReadout',()=>{
  it('labels a logged past day as Fully logged without partial-logging copy',()=>{
    const html=render(row({}));
    expect(html).toContain('Fully logged');
    expect(html).not.toMatch(/Partly logged|not fully logged/i);
  });

  it('labels today in progress as Still logging rather than Partly logged',()=>{
    const html=render(row({complete:false,balance:null}));
    expect(html).toContain('Still logging');
    expect(html).not.toMatch(/Partly logged|not fully logged/i);
  });

  it('labels an empty day as Not logged and explains nothing was logged',()=>{
    const html=render(row({loggedDays:0,balanceDays:0,complete:false,intake:null,balance:null}));
    expect(html).toContain('Not logged');
    expect(html).toContain('Nothing logged');
  });

  it('shows grouped coverage once without duplicating the suffix',()=>{
    const html=render(row({end:'2026-12-23',days:7,loggedDays:3,balanceDays:3,complete:false,balance:null}),'weekly');
    expect(html).toContain('3/7 days logged');
    expect(html).not.toContain('3/7 days logged · 3/7');
    expect(html).toContain('3/7 days');
  });

  it('explains when maintenance is unavailable for a logged day',()=>{
    const html=render(row({maintenance:null,balance:null,balanceDays:0}));
    expect(html).toContain('No maintenance estimate');
  });
});
