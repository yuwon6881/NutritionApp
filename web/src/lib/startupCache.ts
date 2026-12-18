/**
 * Whether a returning account may open straight from its cached workspace while the session is
 * still being validated. A waking server must never hold the last known state back, so the
 * installed Android app (one signed-in account, cleared on sign-out) always opens from cache.
 * A browser needs proof that this account's session is still live (the server-issued hint) or
 * no connection at all.
 */
export function canOpenFromCache(input:{cached:boolean;sameSessionAccount:boolean;online:boolean;native:boolean}):boolean{
  return input.cached&&(input.native||input.sameSessionAccount||!input.online);
}
