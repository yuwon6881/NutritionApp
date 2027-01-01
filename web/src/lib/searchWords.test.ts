import {describe,expect,it} from 'vitest';
import {quotedSearch} from './searchWords';

describe('naming what was searched',()=>{
  it('quotes the words as they were typed, without stray spaces',()=>{
    expect(quotedSearch('  nasi   Kandar ')).toBe('“nasi Kandar”');
  });

  it('shortens a long search and never splits an emoji',()=>{
    expect(quotedSearch('a'.repeat(40))).toBe(`“${'a'.repeat(40)}”`);
    expect(quotedSearch('a'.repeat(41))).toBe(`“${'a'.repeat(40)}…”`);
    expect(quotedSearch('🍜'.repeat(60))).toBe(`“${'🍜'.repeat(40)}…”`);
    expect(quotedSearch(`${'a'.repeat(39)} and more words`)).toBe(`“${'a'.repeat(39)}…”`);
  });
});
