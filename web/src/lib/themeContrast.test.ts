import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';

type Rgb=[number,number,number];
const css=readFileSync(new URL('../index.css',import.meta.url),'utf8');
const palette=(start:string)=>{
  const from=css.indexOf(start);
  const body=css.slice(from,css.indexOf('}',from));
  const colours=Object.fromEntries([...body.matchAll(/--([a-z-]+):(#[0-9A-F]{6})/gi)].map(([,name,hex])=>[name,[1,3,5].map(at=>parseInt(hex.slice(at,at+2),16)) as Rgb]));
  return (name:string)=>{const colour=colours[name];if(!colour)throw new Error(`No --${name}`);return colour;};
};
const channel=(value:number)=>value/255<=.04045?value/255/12.92:((value/255+.055)/1.055)**2.4;
const luminance=([r,g,b]:Rgb)=>.2126*channel(r)+.7152*channel(g)+.0722*channel(b);
const contrast=(one:Rgb,other:Rgb)=>{
  const [light,dark]=[luminance(one),luminance(other)].sort((a,b)=>b-a);
  return (light+.05)/(dark+.05);
};
const tint=(colour:Rgb,ground:Rgb,share:number)=>colour.map((value,at)=>value*share+ground[at]*(1-share)) as Rgb;

// WCAG 2.2: 4.5 for small text, 3 for what shows where a control is.
describe.each([['light',palette(':root{font-family')],['dark',palette(':root[data-theme=dark]{color-scheme')]] as const)('%s theme',(_,colour)=>{
  it.each(['card','muted','raised'])('shows fields and switches that are off on %s',ground=>{
    expect(contrast(colour('control-border'),colour(ground))).toBeGreaterThanOrEqual(3);
    expect(contrast(colour('switch-off'),colour(ground))).toBeGreaterThanOrEqual(3);
  });
  it('shows a switch\'s thumb on its track',()=>{
    expect(contrast(colour('switch-thumb'),colour('switch-off'))).toBeGreaterThanOrEqual(3);
  });
  it.each(['success','weight','carbs','destructive','energy','muted-foreground','primary-ink','protein','fat'])('keeps small %s text readable',name=>{
    for(const ground of ['card','muted','raised'])expect(contrast(colour(name),colour(ground)),ground).toBeGreaterThanOrEqual(4.5);
  });
  it.each([['success',.12],['carbs',.12],['destructive',.11]] as const)('keeps %s text readable on its own tint',(name,share)=>{
    expect(contrast(colour(name),tint(colour(name),colour('card'),share))).toBeGreaterThanOrEqual(4.5);
  });
});
