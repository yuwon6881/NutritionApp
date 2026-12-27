import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {WeighInChange,WeighInContext} from './WeighInBadges';

describe('WeighInChange',()=>{
  it('shows a rise and a drop by their sign, with spoken context',()=>{
    const up=renderToStaticMarkup(createElement(WeighInChange,{change:.4,unit:'kg'}));
    expect(up).toContain('+0.4 kg');
    expect(up).toContain('from the previous weigh-in');
    const down=renderToStaticMarkup(createElement(WeighInChange,{change:-.9,unit:'kg'}));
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
  it('names a note in its short form, and in full on the element',()=>{
    const html=renderToStaticMarkup(createElement(WeighInContext,{context:'digestion'}));
    expect(html).toContain('Digestion</span>');
    expect(html).toContain('title="Digestion or a late large meal"');
    expect(renderToStaticMarkup(createElement(WeighInContext,{context:'poor_sleep'}))).toContain('Poor sleep');
  });
});
