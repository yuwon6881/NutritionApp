/** The card a link asked for on the page it opens, read once when that page's cards mount. */
let target:string|null=null;

export function aimAt(card:string){target=card;}

export function takeTarget(){
  const card=target;
  target=null;
  return card;
}
