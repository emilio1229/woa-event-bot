export type RuneBoundShopCategory =
  | "weapons" | "armour" | "saddles" | "potions"
  | "traits" | "essences" | "treasure" | "progression" | "shiny-creatures";

export type RuneBoundShopItem = {
  id: string;
  name: string;
  category: RuneBoundShopCategory;
  price: number;
  detail?: string;
  quality: boolean;
  cursed?: "weapon" | "armour-set" | "armour-piece";
};

export const RUNEBOUND_SHOP_CATEGORIES: { id: RuneBoundShopCategory; label: string; emoji: string; description: string }[] = [
  { id: "weapons", label: "Weapons & Tools", emoji: "⚔️", description: "Finished crafted weapons and tools" },
  { id: "armour", label: "Armour", emoji: "🛡️", description: "Full armour sets and individual pieces" },
  { id: "saddles", label: "Saddles", emoji: "🐎", description: "Approved saddle tiers" },
  { id: "potions", label: "Potions", emoji: "🧪", description: "Breeding, utility and explorer potions" },
  { id: "traits", label: "Creature Traits", emoji: "✨", description: "Approved trait tiers and bundles" },
  { id: "essences", label: "Shiny Essences", emoji: "🔮", description: "Essence class pricing" },
  { id: "treasure", label: "Treasure", emoji: "🗝️", description: "Ascendant maps and keys" },
  { id: "progression", label: "Progression", emoji: "🏆", description: "Approved progression items" },
  { id: "shiny-creatures", label: "Shiny Creatures", emoji: "🌟", description: "Fully tamed Shiny creature minimums by tier and essence class; approved stat limits apply" }
];

const items: RuneBoundShopItem[] = [
  ...[
    ["magic-wand","Magic Wand",2000],["metal-tool-set","Metal Tool Set",3000],
    ["harpoon-launcher","Harpoon Launcher",600],["power-tool-staff-combo","Power & Tool Staff Combo",3000],
    ["longneck-rifle","Longneck Rifle",800],["metal-sword","Metal Sword",2400],
    ["pump-shotgun","Pump Shotgun",3000],["tek-rifle","Tek Rifle",3000],
    ["chainsaw","Chainsaw",800],["fabricated-sniper","Fabricated Sniper",800],
    ["fabricated-crossbow","Fabricated Crossbow",800],["mining-drill","Mining Drill",3000],
    ["compound-bow","Compound Bow",800],["assault-rifle","Assault Rifle",600],
    ["tek-spear","Tek Spear",3000],["tek-sword","Tek Sword",3000]
  ].map(([id,name,price]) => ({ id:String(id),name:String(name),price:Number(price),category:"weapons" as const,quality:true,cursed:"weapon" as const })),
  ...[
    ["flak-set","Flak Armour • Full Set",4000],["flak-piece","Flak Armour • Per Piece",800],
    ["hazmat-set","Hazmat • Full Set",3000],["hazmat-piece","Hazmat • Per Piece",600],
    ["scuba-set","Scuba • Full Set",3000],["scuba-piece","Scuba • Per Piece",750],
    ["riot-set","Riot • Full Set",3000],["riot-piece","Riot • Per Piece",600],
    ["arctic-set","Arctic Scout • Full Set",2000],["arctic-piece","Arctic Scout • Per Piece",400],
    ["ghillie-set","Ghillie • Full Set",2000],["ghillie-piece","Ghillie • Per Piece",400],
    ["tek-armour-set","Tek Armour • Full Set",5000],["tek-armour-piece","Tek Armour • Per Piece",1000]
  ].map(([id,name,price]) => ({id:String(id),name:String(name),price:Number(price),category:"armour" as const,quality:true,cursed:String(id).endsWith("-set")?"armour-set" as const:"armour-piece" as const})),
  ...[
    ["saddle-legendary","Legendary Saddle",4000],["saddle-boss","Boss Saddle",3000],
    ["saddle-a","A-Tier Saddle",2000],["saddle-b","B-Tier Saddle",800],["saddle-c","C-Tier Saddle",400]
  ].map(([id,name,price]) => ({id:String(id),name:String(name),price:Number(price),category:"saddles" as const,quality:true})),
  ...[
    ["gender-change","Gender Change Potion",4000],["remating","Remating Potion",4000],["grow-up","Grow Up Potion",3000],
    ["crafting-skill","Crafting Skill Potion",200],["recolour","Recolour Potion",1500],["chibi","Chibi Potion",1500],
    ["insta-tame","Insta Tame Potion",3000],["speed","Speed Potion",2000],
    ["radiation-resistance","Radiation Resistance Potion",2000],["heat-resistance","Heat Resistance Potion",2000],
    ["cold-resistance","Cold Resistance Potion",2000]
  ].map(([id,name,price]) => ({id:String(id),name:String(name),price:Number(price),category:"potions" as const,quality:false})),
  ...[
    ["trait-tier-1","Tier 1 Trait",1000],["trait-tier-2","Tier 2 Trait",2000],["trait-tier-3","Tier 3 Trait",4000],
    ["trait-tier-3-five","5 × Tier 3 Traits",15000],["trait-premium-s","Premium S-Tier T3 Trait",6000],["trait-legendary","Legendary T3 Trait",8000]
  ].map(([id,name,price]) => ({id:String(id),name:String(name),price:Number(price),category:"traits" as const,quality:false})),
  ...[
    ["essence-first","1st Class Shiny Essence",25000],["essence-second","2nd Class Shiny Essence",20000],["essence-third","3rd Class Shiny Essence",15000]
  ].map(([id,name,price]) => ({id:String(id),name:String(name),price:Number(price),category:"essences" as const,quality:false})),
  {id:"treasure-cache-map",name:"Ascendant Treasure Cache Map",price:600,detail:"600 each • 12,000 per 20",category:"treasure",quality:false},
  {id:"dragon-hoard-key",name:"Ascendant Dragon Hoard Key",price:500,detail:"500 each • 10,000 per 20",category:"treasure",quality:false},
  {id:"shiny-c-3rd",name:"C Tier • 3rd Class Shiny",price:17000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-c-2nd",name:"C Tier • 2nd Class Shiny",price:22000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-c-1st",name:"C Tier • 1st Class Shiny",price:27000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-b-3rd",name:"B Tier • 3rd Class Shiny",price:19000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-b-2nd",name:"B Tier • 2nd Class Shiny",price:24000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-b-1st",name:"B Tier • 1st Class Shiny",price:29000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-a-3rd",name:"A Tier • 3rd Class Shiny",price:25000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-a-2nd",name:"A Tier • 2nd Class Shiny",price:30000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-a-1st",name:"A Tier • 1st Class Shiny",price:35000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-s-3rd",name:"S Tier • 3rd Class Shiny",price:30000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-s-2nd",name:"S Tier • 2nd Class Shiny",price:35000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-s-1st",name:"S Tier • 1st Class Shiny",price:40000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-legendary-3rd",name:"Legendary Tier • 3rd Class Shiny",price:35000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-legendary-2nd",name:"Legendary Tier • 2nd Class Shiny",price:40000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-legendary-1st",name:"Legendary Tier • 1st Class Shiny",price:45000,detail:"Fully tamed Shiny; approved stat limits apply",category:"shiny-creatures",quality:false},
  {id:"shiny-c-colour-only",name:"C Tier • Standard Colour-Only Shiny",price:4000,detail:"Standard creature tier price + 2,000",category:"shiny-creatures",quality:false},
  {id:"shiny-b-colour-only",name:"B Tier • Standard Colour-Only Shiny",price:6000,detail:"Standard creature tier price + 2,000",category:"shiny-creatures",quality:false},
  {id:"shiny-a-colour-only",name:"A Tier • Standard Colour-Only Shiny",price:12000,detail:"Standard creature tier price + 2,000",category:"shiny-creatures",quality:false},
  {id:"shiny-s-colour-only",name:"S Tier • Standard Colour-Only Shiny",price:17000,detail:"Standard creature tier price + 2,000",category:"shiny-creatures",quality:false},
  {id:"shiny-legendary-colour-only",name:"Legendary Tier • Standard Colour-Only Shiny",price:22000,detail:"Standard creature tier price + 2,000",category:"shiny-creatures",quality:false},
  {id:"max-level-token",name:"Max Level Up Token",price:10000,category:"progression",quality:false},
  {id:"shiny-tracker",name:"Shiny Tracker",price:30000,category:"progression",quality:false}
];

export function runeBoundShopItems(category: RuneBoundShopCategory) {
  return items.filter(item => item.category === category);
}

export function findRuneBoundShopItem(id: string) {
  return items.find(item => item.id === id);
}

export function calculateRuneBoundShopPrice(input: {
  item: RuneBoundShopItem;
  quantity: number;
  qualityPercent?: 25 | 50 | 75 | 100;
  cursed?: boolean;
  materialCost?: number;
  saddleType?: "standard" | "tek";
  armourValue?: number;
  durabilityValue?: number;
}) {
  const { item, quantity } = input;
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000) {
    throw new Error("Quantity must be a whole number from 1 to 10,000.");
  }
  let qualityPercent = item.quality ? (input.qualityPercent ?? 100) : 100;
  let qualityRatio: number | undefined;
  if (item.category === "saddles") {
    if (!input.saddleType || input.armourValue === undefined || input.durabilityValue === undefined) {
      throw new Error("Enter the saddle type, armour rating and durability before calculating.");
    }
    if (![input.armourValue, input.durabilityValue].every(value => Number.isFinite(value) && value >= 0)) {
      throw new Error("Saddle armour and durability must be valid non-negative numbers.");
    }
    const armourCap = input.saddleType === "tek" ? 223.2 : 124;
    const durabilityCap = input.saddleType === "tek" ? 2086 : 1738;
    if (input.armourValue > armourCap) throw new Error("This saddle exceeds the approved " + (input.saddleType === "tek" ? "Tek" : "standard") + " armour cap of " + armourCap + ". Above-cap equipment cannot be sold.");
    if (input.durabilityValue > durabilityCap) throw new Error("This saddle exceeds the approved " + (input.saddleType === "tek" ? "Tek" : "standard") + " durability cap of " + durabilityCap + ". Above-cap equipment cannot be sold.");
    qualityRatio = input.armourValue / armourCap * 100;
    qualityPercent = qualityRatio < 50 ? 25 : qualityRatio < 75 ? 50 : qualityRatio < 90 ? 75 : 100;
  }
  const unitBase = Math.floor(item.price * qualityPercent / 100);
  const cursedUnit = input.cursed && item.cursed === "weapon" ? 600
    : input.cursed && item.cursed === "armour-set" ? 1000
    : input.cursed && item.cursed === "armour-piece" ? Math.ceil(1000 * item.price / armourSetPrice(item.id))
    : 0;
  const materialCost = input.materialCost ?? 0;
  if (!Number.isSafeInteger(materialCost) || materialCost < 0 || materialCost > 100000000) {
    throw new Error("Material cost must be a whole, non-negative point amount.");
  }
  const unitMinimum = unitBase + cursedUnit;
  return {
    item,
    quantity,
    qualityPercent,
    qualityRatio,
    saddleType: input.saddleType,
    armourValue: input.armourValue,
    durabilityValue: input.durabilityValue,
    unitBase,
    cursedUnit,
    materialCost,
    subtotal: unitMinimum * quantity,
    total: unitMinimum * quantity + materialCost
  };
}

function armourSetPrice(id: string) {
  const base = id.replace(/-piece$/, "-set");
  return items.find(item => item.id === base)?.price ?? 1;
}
