import {afterEach,describe,expect,it,vi} from 'vitest';
import {loadSplitModule} from './splitModules';

const listFiles=(list:Record<string,string[]>|null)=>vi.stubGlobal('document',{getElementById:()=>list&&{textContent:JSON.stringify(list)}});
const script=()=>new Response('export {}',{headers:{'Content-Type':'text/javascript'}});

afterEach(()=>vi.unstubAllGlobals());

describe('loadSplitModule',()=>{
  it('imports only once every file has arrived, and downloads again after a failure',async()=>{
    listFiles({LogFood:['/assets/a.js','/assets/a.css']});
    let connected=false;
    const fetcher=vi.fn(async(file:string)=>{
      if(!connected&&file.endsWith('.css'))throw new TypeError('Failed to fetch');
      return script();
    });
    vi.stubGlobal('fetch',fetcher);
    const load=vi.fn(async()=>'module');
    await expect(loadSplitModule('LogFood',load)).rejects.toThrow('Failed to fetch');
    expect(load).not.toHaveBeenCalled();
    connected=true;
    expect(await loadSplitModule('LogFood',load)).toBe('module');
    // The script had arrived the first time, so only the stylesheet is asked for again.
    expect(fetcher.mock.calls.map(([file])=>file)).toEqual(['/assets/a.js','/assets/a.css','/assets/a.css']);
  });

  it('treats a missing file, or a page in its place, as a failed download',async()=>{
    listFiles({ActivityCards:['/assets/gone.js'],WeightHistoryCard:['/assets/page.js']});
    vi.stubGlobal('fetch',vi.fn(async(file:string)=>file.includes('gone')?new Response('',{status:404})
      :new Response('<html></html>',{headers:{'Content-Type':'text/html'}})));
    const load=vi.fn(async()=>'module');
    await expect(loadSplitModule('ActivityCards',load)).rejects.toThrow('/assets/gone.js (404)');
    await expect(loadSplitModule('WeightHistoryCard',load)).rejects.toThrow('/assets/page.js');
    expect(load).not.toHaveBeenCalled();
  });

  it('imports directly where the page lists no files',async()=>{
    listFiles(null);
    expect(await loadSplitModule('LogFood',async()=>'module')).toBe('module');
  });
});
