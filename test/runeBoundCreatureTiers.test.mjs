import assert from "node:assert/strict";
import test from "node:test";
import { getRuneBoundCreatureTier, listRuneBoundCreatures } from "../dist/services/runeBoundCreatureTiers.js";

test("contains every creature in the approved WoA tier roster exactly once", () => {
  const creatures = listRuneBoundCreatures();
  const names = creatures.map(item => item.name);
  assert.equal(new Set(names).size, names.length);
  assert.equal(creatures.length, 135);
});

test("uses the confirmed Legendary placements", () => {
  for (const name of ["Boaratos", "Zaldrir Dragon", "Cerberax", "Khoron", "Megachelon", "Nanuqo", "Ossidon", "Silvanor", "Umbra", "Vitryon", "Xeranox"]) {
    assert.equal(getRuneBoundCreatureTier(name)?.tier, "Legendary", name);
  }
});

test("uses the approved base creature tiers", () => {
  assert.equal(getRuneBoundCreatureTier("Rex")?.tier, "A");
  assert.equal(getRuneBoundCreatureTier("Wyvern")?.tier, "S");
  assert.equal(getRuneBoundCreatureTier("Ice Wyvern")?.tier, "A");
  assert.equal(getRuneBoundCreatureTier("Maeguana")?.tier, "B");
  assert.equal(getRuneBoundCreatureTier("Maewing")?.tier, "B");
  assert.equal(getRuneBoundCreatureTier("Shoulder Pets")?.tier, "C");
});

test("recognizes Tek, S-Dino, Shiny, Aberrant, X and skeletal variants as base-tier variants", () => {
  for (const name of ["Tek Rex", "S-Rex", "Shiny Rex", "Aberrant Rex", "X-Rex", "Skeletal Rex", "Rex (Tek)", "Rex Tek"]) {
    const match = getRuneBoundCreatureTier(name);
    assert.equal(match?.tier, "A", name);
    assert.equal(match?.creatureName, "Rex", name);
  }
  assert.equal(getRuneBoundCreatureTier("Tek Rex")?.tek, true);
  assert.equal(getRuneBoundCreatureTier("S-Rex")?.tek, false);
});

test("supports common creature aliases and punctuation-insensitive names", () => {
  assert.equal(getRuneBoundCreatureTier("Griffin")?.creatureName, "Gryphon");
  assert.equal(getRuneBoundCreatureTier("Rockdrake")?.creatureName, "Rock Drake");
  assert.equal(getRuneBoundCreatureTier("Zaldrir")?.creatureName, "Zaldrir Dragon");
  assert.equal(getRuneBoundCreatureTier("Maewing / Maeguana")?.tier, "B");
  assert.equal(getRuneBoundCreatureTier("Scorpion / Titanoscorpius")?.tier, "B");
  assert.equal(getRuneBoundCreatureTier("S-Spinosaurus")?.creatureName, "Spino");
  assert.equal(getRuneBoundCreatureTier("S-Magmasaurus")?.creatureName, "Magmasaur");
  assert.equal(getRuneBoundCreatureTier("S-Trike")?.creatureName, "Triceratops");
  assert.equal(getRuneBoundCreatureTier("S-Fire Wyvern")?.tier, "S");
});

test("does not guess tiers for unknown or empty creature names", () => {
  assert.equal(getRuneBoundCreatureTier(""), null);
  assert.equal(getRuneBoundCreatureTier("Not A Real Creature"), null);
});
