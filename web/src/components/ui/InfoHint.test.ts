import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {InfoHint} from './InfoHint';

describe('InfoHint',()=>{
  it('renders a collapsed accessible info trigger without showing the note inline',()=>{
    const html=renderToStaticMarkup(createElement(InfoHint,{
      label:'About maintenance estimates',
      text:'Estimates older than 90 days are historical. Later diary edits do not recalculate them.',
    }));
    expect(html).toContain('aria-label="About maintenance estimates"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('Estimates older than 90 days');
  });
});
