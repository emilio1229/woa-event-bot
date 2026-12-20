import assert from "node:assert/strict";
import test from "node:test";
import { calculateRuneBoundPrice } from "../dist/services/runeBoundCalculator.js";

const zeroStats = () => Array(8).fill(0);

test("uses the exact tier prices and Tek surcharge", () => {
  assert.equal(calculateRuneBoundPrice({ tier: 2000, tek: false, stats: zeroStats(), mutationPoints: 0, otherFees: 0 }).total, 2000);
  assert.equal(calculateRuneBoundPrice({ tier: 20000, tek: true, stats: zeroStats(), mutationPoints: 0, otherFees: 0 }).total, 24000);
});

test("prices each base stat independently at the configured band boundaries", () => {
  const expected = [[49, 0], [50, 813], [54, 813], [55, 1625], [60, 3250], [65, 4875], [70, 6500], [75, 8125], [80, 9750]];
  for (const [value, fee] of expected) {
    const stats = zeroStats();
    stats[0] = value;
    const result = calculateRuneBoundPrice({ tier: 10000, tek: false, stats, mutationPoints: 0, otherFees: 0 });
    assert.equal(result.fees.find(item => item.label === "Health")?.amount, fee, "Health " + value);
    assert.equal(result.total, 10000 + fee);
  }
});

test("prices mutation points by the exact bands", () => {
  const expected = [[0, 0], [2, 650], [10, 650], [12, 1625], [22, 3250], [42, 6500], [62, 9750], [82, 13000], [100, 13000]];
  for (const [value, fee] of expected) {
    const result = calculateRuneBoundPrice({ tier: 10000, tek: false, stats: zeroStats(), mutationPoints: value, otherFees: 0 });
    assert.equal(result.fees.find(item => item.label === "Mutation points")?.amount, fee, "mutations " + value);
    assert.equal(result.total, 10000 + fee);
  }
});

test("102 or more mutation points require Council approval and have no total", () => {
  for (const mutationPoints of [102, 104, 200]) {
    const result = calculateRuneBoundPrice({ tier: 10000, tek: false, stats: zeroStats(), mutationPoints, otherFees: 500 });
    assert.equal(result.requiresCouncil, true);
    assert.equal(result.total, null);
    assert.equal(result.fees.find(item => item.label === "Mutation points")?.amount, null);
  }
});

test("rejects odd mutation points, negative values, fractions and invalid tiers", () => {
  const base = { tier: 10000, tek: false, stats: zeroStats(), mutationPoints: 0, otherFees: 0 };
  assert.throws(() => calculateRuneBoundPrice({ ...base, mutationPoints: 3 }), /steps of 2/);
  assert.throws(() => calculateRuneBoundPrice({ ...base, otherFees: -1 }), /non-negative whole number/);
  assert.throws(() => calculateRuneBoundPrice({ ...base, stats: [0, 0, 0, 0, 0, 0, 0, 1.5] }), /non-negative whole number/);
  assert.throws(() => calculateRuneBoundPrice({ ...base, tier: 999 }), /valid creature tier/);
});
