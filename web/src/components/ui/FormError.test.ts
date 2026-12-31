import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {FieldError} from './Form';
import {FormError} from './FormError';

const formError=(props:{title?:string;message?:string|null})=>renderToStaticMarkup(createElement(FormError,props));

describe('FormError',()=>{
  it('takes no room until there is something to say',()=>{
    expect(formError({title:'Weigh-in not saved'})).toBe('');
    expect(formError({title:'Weigh-in not saved',message:''})).toBe('');
    expect(formError({message:null})).toBe('');
  });
  it('is the shared failure card, announced, with what did not happen before the reason',()=>{
    const html=formError({title:'Weigh-in not saved',message:'Could not reach Nutrition.'});
    expect(html).toContain('card-feedback error is-compact');
    expect(html).toContain('role="alert"');
    expect(html.indexOf('Weigh-in not saved')).toBeLessThan(html.indexOf('Could not reach Nutrition.'));
  });
  it('needs no title when the message says it all',()=>{
    expect(formError({message:'Choose at least one photo before saving.'})).not.toContain('<strong>');
  });
});

it('names a field error for the control it describes',()=>{
  const html=renderToStaticMarkup(createElement(FieldError,{id:'goal-error',children:'Choose a goal to continue.'}));
  expect(html).toMatch(/^<small id="goal-error" class="field-error" role="alert">/);
  expect(html).toContain('<span>Choose a goal to continue.</span>');
});
