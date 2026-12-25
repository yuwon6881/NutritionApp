/** Why the server held its maintenance estimate on a day, grouped into the few causes a person can act on. */
export type HoldKind='logging'|'weighIns'|'intakeChange'|'weightShift'|'unlogged'|'review'|'other';

// Ordered checks against the server's hold sentences in Domain/Expenditure.cs; the first match wins.
const holdPatterns:readonly [RegExp,HoldKind][]=[
  [/Holding: need at least \d+ logged days|shorter window needs at least/,'logging'],
  [/retained weigh-ins spanning/,'weighIns'],
  [/Water and glycogen shift/,'intakeChange'],
  [/slopes disagree|do not cover both ends/,'weightShift'],
  [/across unlogged days/,'unlogged'],
  [/outside the supported range/,'review']
];

/** The hold cause for a trajectory point, or null when the estimate was free to move that day. */
export function holdKind(reason:string|null):HoldKind|null{
  if(reason==null)return null;
  return holdPatterns.find(([pattern])=>pattern.test(reason))?.[1]??'other';
}
