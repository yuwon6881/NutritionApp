import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {WeighInChange,WeighInContext} from './WeighInBadges';

describe('WeighInChange',()=>{
  it('shows a rise and a drop as direction badges with spoken context',()=>{
    const up=renderToStaticMarkup(createElement(WeighInChange,{change:.4,unit:'kg'}));
    expect(up).toContain('is-up');
    expect(up).toContain('+0.4 kg');
    expect(up).toContain('from the previous weigh-in');
    const down=renderToStaticMarkup(createElement(WeighInChange,{change:-.9,unit:'kg'}));
    expect(down).toContain('is-down');
    expect(down).toContain('−0.9 kg');
  });

  it('treats a change that rounds to zero as no change',()=>{
    const html=renderToStaticMarkup(createElement(WeighInChange,{change:.02,unit:'kg'}));
    expect(html).toContain('is-flat');
    expect(html).toContain('No change');
    expect(html).not.toContain('−0');
  });
});

describe('WeighInContext',()=>{
  it('styles unsure, temporary and genuine notes differently',()=>{
    expect(renderToStaticMarkup(createElement(WeighInContext,{context:'unsure',label:'Unsure'}))).toContain('is-unsure');
    expect(renderToStaticMarkup(createElement(WeighInContext,{context:'high_sodium',label:'Salty food'}))).toContain('is-temporary');
    expect(renderToStaticMarkup(createElement(WeighInContext,{context:'genuine_change',label:'A genuine change'}))).toContain('is-genuine');
  });
});
