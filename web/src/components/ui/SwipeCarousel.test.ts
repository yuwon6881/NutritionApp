import {describe,expect,it} from 'vitest';
import {edgeWrapDirection} from './SwipeCarousel';

describe('edgeWrapDirection',()=>{
  it('never wraps a 2-slide swipe that started at slide 0 and scrolled past the midpoint',()=>{
    expect(edgeWrapDirection({
      dx:-200,
      dy:4,
      startIndex:0,
      startScrollLeft:0,
      scrollLeft:193,
      maxScroll:346,
      count:2,
    })).toBe(0);
  });

  it('wraps forward from the last slide and backward from the first when at the boundary',()=>{
    expect(edgeWrapDirection({
      dx:-80,
      dy:0,
      startIndex:1,
      startScrollLeft:346,
      scrollLeft:346,
      maxScroll:346,
      count:2,
    })).toBe(1);

    expect(edgeWrapDirection({
      dx:80,
      dy:0,
      startIndex:0,
      startScrollLeft:0,
      scrollLeft:0,
      maxScroll:346,
      count:2,
    })).toBe(-1);
  });

  it('ignores short or mostly vertical gestures and single-slide carousels',()=>{
    expect(edgeWrapDirection({dx:-40,dy:0,startIndex:1,startScrollLeft:346,scrollLeft:346,maxScroll:346,count:2})).toBe(0);
    expect(edgeWrapDirection({dx:-70,dy:70,startIndex:1,startScrollLeft:346,scrollLeft:346,maxScroll:346,count:2})).toBe(0);
    expect(edgeWrapDirection({dx:-100,dy:0,startIndex:0,startScrollLeft:0,scrollLeft:0,maxScroll:0,count:1})).toBe(0);
  });
});
