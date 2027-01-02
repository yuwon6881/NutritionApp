import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it,vi} from 'vitest';
import {lazyDialog} from './lazyDialog';

const Greeting=({name}:{name:string})=>createElement('p',null,`Hello ${name}`);

describe('a dialog whose code loads later',()=>{
  it('shows nothing until its code is here, and then all of it in the first frame',async()=>{
    const load=vi.fn(async()=>Greeting);
    const Dialog=lazyDialog(load);
    expect(renderToStaticMarkup(createElement(Dialog,{name:'Ana'}))).toBe('');
    await Promise.all([Dialog.preload(),Dialog.preload()]);
    await Dialog.preload();
    expect(load).toHaveBeenCalledOnce();
    expect(renderToStaticMarkup(createElement(Dialog,{name:'Ana'}))).toBe('<p>Hello Ana</p>');
  });

  it('keeps a failed preparation to itself and asks again next time',async()=>{
    const load=vi.fn<()=>Promise<typeof Greeting>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(Greeting);
    const Dialog=lazyDialog(load);
    await expect(Dialog.preload()).resolves.toBeUndefined();
    await Dialog.preload();
    expect(load).toHaveBeenCalledTimes(2);
    expect(renderToStaticMarkup(createElement(Dialog,{name:'Ben'}))).toBe('<p>Hello Ben</p>');
  });
});
