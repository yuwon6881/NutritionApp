/** The longest food search the server accepts (`FoodCatalog`). */
export const SEARCH_MAX_LENGTH=100;
const QUOTED_LENGTH=40;

/** What to do after a search that found nothing, in every list of foods. */
export const NO_MATCH_HINT='Check the spelling or try another word.';

/** The searched words in quotes, shortened so a pasted sentence cannot fill the screen. */
export function quotedSearch(query:string):string{
  const letters=Array.from(query.trim().replace(/\s+/g,' '));
  const words=letters.length>QUOTED_LENGTH?`${letters.slice(0,QUOTED_LENGTH).join('').trimEnd()}…`:letters.join('');
  return `“${words}”`;
}
