/** Waits between passes that moved nothing: a lost upload's first check, its next one, then the point where it settles. */
const STALLED_DELAYS_MS = [20_000, 150_000, 600_000];
const NEXT_PASS_DELAY_MS = 1_000;

/**
 * Keeps upload passes going while the app is open and records still wait. One pass is short, so a large
 * batch needs several, and an upload whose answer was lost is checked again a little later. Passes that
 * move nothing back off and then stop; the next visit or the daily sweep carries on from there.
 */
export class UploadFollowUp {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stalled = 0;

  /** Plans the pass after one that left `after` of `before` records waiting. */
  schedule(before: number, after: number, run: () => void) {
    this.cancel();
    // More waiting than before is new work, which deserves a prompt pass too.
    const moved = after !== before;
    if (moved || after === 0) this.stalled = 0;
    if (after === 0) return;
    const delay = moved ? NEXT_PASS_DELAY_MS : STALLED_DELAYS_MS[this.stalled++];
    if (delay === undefined) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      // A hidden app sends nothing; returning to it runs its own pass.
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') run();
    }, delay);
  }

  reset() {
    this.cancel();
    this.stalled = 0;
  }

  private cancel() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
