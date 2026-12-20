import test from "node:test";
import assert from "node:assert/strict";
import {
  COMMUNITY_TIERS,
  getLevelProgress,
  getUnlockedCommunityTitles,
  xpRequiredForLevel
} from "../dist/services/communityProgressService.js";

test("Level 100 requires exactly 500,000 lifetime XP", () => {
  assert.equal(xpRequiredForLevel(100), 500000);
  assert.equal(getLevelProgress(500000n).level, 100);
});

test("community progression continues beyond Level 100", () => {
  const level101Xp = xpRequiredForLevel(101);
  assert.ok(level101Xp > 500000);
  assert.equal(getLevelProgress(BigInt(level101Xp)).level, 101);
  assert.equal(getLevelProgress(BigInt(level101Xp - 1)).level, 100);
});

test("high levels remain discoverable and keep the Eternal tier", () => {
  const level250Xp = xpRequiredForLevel(250);
  const progress = getLevelProgress(BigInt(level250Xp));
  assert.equal(progress.level, 250);
  assert.equal(progress.tier, "Eternal");
  assert.equal(progress.nextLevelXp, xpRequiredForLevel(251));
  assert.ok(progress.remaining > 0);
});

test("the highest current role remains unlocked beyond Level 100", () => {
  const titles = getUnlockedCommunityTitles(500000n);
  assert.ok(titles.includes("Eternal"));
  assert.ok(COMMUNITY_TIERS.some(tier => tier.name === "Eternal" && tier.max === 100));
  assert.ok(getUnlockedCommunityTitles(BigInt(xpRequiredForLevel(250))).includes("Eternal"));
});
