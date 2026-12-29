/** Source text the API put on fatsecret results before that provider was retired. Saved foods and
 * diary entries logged from them keep it, and its terms require attribution wherever they show. */
export const FATSECRET_SOURCE='Powered by fatsecret';
export const FATSECRET_ATTRIBUTION_URL='https://platform.fatsecret.com';

export const isFatSecretSource=(source:string)=>source===FATSECRET_SOURCE||source==='fatsecret'||source.toLowerCase().includes('fatsecret');

/** A saved food reads "Saved food" whatever estimate it began as; the AI origin only matters while reviewing the estimate. */
export const displaySource=(source:string)=>/^saved food\s*\/\s*ai\b/i.test(source)?'Saved food':source;

/** Where an entry's figures came from, in plain words, for the food's own editor. */
export const sourceNote=(source:string)=>source==='manual'?'Entered by hand':`Source: ${displaySource(source)}`;

/** A source's name alone, for a list row. The licence and record number stay in the food's review. */
export function shortSource(source:string){
  const name=displaySource(source).split(' / ')[0].trim();
  return /^usda\b/i.test(name)?'USDA':name;
}
