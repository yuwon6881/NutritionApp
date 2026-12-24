import {basename,extname} from 'node:path';
import type {Plugin,Rollup} from 'vite';
import {SPLIT_FILES_ID,SPLIT_MODULES} from '../src/lib/splitModuleNames';

type Bundle=Rollup.OutputBundle;

/** Every file that running `start` needs: its own script, the scripts those import, and their styles. */
function filesNeeded(bundle:Bundle,start:Rollup.OutputChunk):Set<string>{
  const files=new Set<string>();
  const visit=(name:string)=>{
    if(files.has(name))return;
    files.add(name);
    const chunk=bundle[name];
    if(chunk?.type!=='chunk')return;
    chunk.viteMetadata?.importedCss.forEach(style=>files.add(style));
    chunk.imports.forEach(visit);
  };
  visit(start.fileName);
  return files;
}

/** Lists in the built page which files each split module needs beyond the ones the page starts with. */
export function splitFiles():Plugin{
  return {
    name:'split-files',
    apply:'build',
    transformIndexHtml:{
      order:'post',
      handler(_html,context){
        const bundle=context.bundle??{};
        const chunks=Object.values(bundle).filter(output=>output.type==='chunk');
        const entry=chunks.find(chunk=>chunk.isEntry);
        if(!entry)throw new Error('The build has no entry script.');
        const loaded=filesNeeded(bundle,entry);
        const list=Object.fromEntries(SPLIT_MODULES.map(name=>{
          const chunk=chunks.find(({facadeModuleId})=>facadeModuleId&&basename(facadeModuleId,extname(facadeModuleId))===name);
          if(!chunk)throw new Error(`${name} is not split into its own file. Update src/lib/splitModuleNames.ts.`);
          return [name,[...filesNeeded(bundle,chunk)].filter(file=>!loaded.has(file)).map(file=>`/${file}`)];
        }));
        return [{tag:'script',attrs:{type:'application/json',id:SPLIT_FILES_ID},children:JSON.stringify(list),injectTo:'body'}];
      },
    },
  };
}
