// Comparing recordings, which are far too long to list every difference between.
import assert from "node:assert/strict";

/** Two recordings are the same all the way through. If they aren't, this says where they part. */
export function same(actual: ArrayLike<number>, expected: ArrayLike<number>): void {
  assert.equal(actual.length, expected.length, "one recording is longer than the other");
  for (let i = 0; i < actual.length; i++) {
    if (!Object.is(actual[i], expected[i])) {
      assert.fail(`the recordings differ from sample ${i}: ${actual[i]} instead of ${expected[i]}`);
    }
  }
}
