import {expect,type Locator} from '@playwright/test';

/**
 * Shows one view of a card's carousel. Its track is a native scroll-snap scroller, so scrolling it is
 * what a swipe does, at every window size.
 * After a resize the carousel puts its open view back and holds it for a moment, so a scroll in the
 * same instant is undone. No finger is that fast: the resize is allowed to finish first.
 */
export async function showView(card:Locator,index:number){
  const track=card.locator('.swipe-carousel-track');
  await track.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await expect(track).not.toHaveAttribute('data-navigating');
  await track.evaluate((element,view)=>element.scrollTo({left:element.clientWidth*view,behavior:'instant'}),index);
  await expect(card.locator('.swipe-carousel-slide').nth(index)).not.toHaveAttribute('inert');
}
