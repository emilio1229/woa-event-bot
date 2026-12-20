import assert from "node:assert/strict";
import test from "node:test";
import { calculateRuneBoundShopPrice, findRuneBoundShopItem } from "../dist/services/runeBoundShopCalculator.js";

test("standard and Tek saddles both accept durability up to 1400", () => {
  for (const saddleType of ["standard", "tek"]) {
    const result = calculateRuneBoundShopPrice({
      item: findRuneBoundShopItem("saddle-a"),
      quantity: 1,
      saddleType,
      armourValue: saddleType === "tek" ? 223.2 : 124,
      durabilityValue: 1400
    });
    assert.equal(result.durabilityValue, 1400);
  }
});

test("standard and Tek saddles both reject durability above 1400", () => {
  for (const saddleType of ["standard", "tek"]) {
    assert.throws(() => calculateRuneBoundShopPrice({
      item: findRuneBoundShopItem("saddle-a"),
      quantity: 1,
      saddleType,
      armourValue: saddleType === "tek" ? 223.2 : 124,
      durabilityValue: 1401
    }), /durability cap of 1400/);
  }
});

test("the existing Standard and Tek armour caps remain unchanged", () => {
  assert.throws(() => calculateRuneBoundShopPrice({
    item: findRuneBoundShopItem("saddle-a"),
    quantity: 1,
    saddleType: "standard",
    armourValue: 124.1,
    durabilityValue: 1400
  }), /armour cap of 124/);
  assert.throws(() => calculateRuneBoundShopPrice({
    item: findRuneBoundShopItem("saddle-a"),
    quantity: 1,
    saddleType: "tek",
    armourValue: 223.3,
    durabilityValue: 1400
  }), /armour cap of 223.2/);
});
