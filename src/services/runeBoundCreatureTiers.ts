export type RuneBoundCreatureTier = "Legendary" | "S" | "A" | "B" | "C";
export type RuneBoundCreatureMatch = {
  inputName: string;
  creatureName: string;
  tier: RuneBoundCreatureTier;
  tierValue: 20000 | 15000 | 10000 | 4000 | 2000;
  tek: boolean;
  variant: string | null;
};

const CREATURES: Record<RuneBoundCreatureTier, string[]> = {
  Legendary: [
    "Aureliax", "Astrocetus", "Cyclops", "Desolatitan", "Drathorak", "Gargantar",
    "Gigadesmodus", "Glaucus", "Hatzegopteryx", "Pyraxus", "Boaratos",
    "Zaldrir Dragon", "Cerberax", "Khoron", "Megachelon", "Nanuqo", "Ossidon",
    "Silvanor", "Umbra", "Vitryon", "Xeranox"
  ],
  S: [
    "Acrocanthosaurus", "Brachiosaurus", "Carcharodontosaurus", "Dreadmare",
    "Dreadnoughtus", "Giganotosaurus", "Gloon", "Grand Tortugar", "Magmasaur",
    "Mosasaurus", "Oasisaur", "Palaeoctopus", "Qilin", "Rhyniognatha", "Rock Drake",
    "Shastasaurus", "Thrall", "Tusoteuthis", "Tyrannodominator", "Wyvern"
  ],
  A: [
    "Archelon", "Basilisk", "Basilosaurus", "Bloodstalker", "Ceratosaurus",
    "Concavenator", "Cryolophosaurus", "Deinosuchus", "Deinotherium", "Desmodus",
    "Drakeling", "Elderclaw", "Enigmasaur", "Fasolasuchus", "Fenrir", "Ferox",
    "Gigantoraptor", "Gryphon", "Helicoprion", "Ice Wyvern", "Malwyn", "Managarmr",
    "Megalosaurus", "Megaraptor", "Megatherium", "Minotaurus", "Phoenix",
    "Plesiosaur", "Pyromane", "Quetzal", "Ravager", "Reaper", "Rex", "Solwyn",
    "Spino", "Tapejara", "Veilwyn", "Velonasaur", "Xiphactinus", "Yi Ling",
    "Yutyrannus", "Zuffin"
  ],
  B: [
    "Allosaurus", "Andrewsarchus", "Ankylosaurus", "Armadoggo", "Argentavis",
    "Baryonyx", "Bison", "Burrowbuck", "Castoroides", "Daeodon", "Deinonychus",
    "Dire Bear", "Direwolf", "Doedicurus", "Gacha", "Maewing", "Maeguana",
    "Mammoth", "Mantis", "Megalodon", "Otter", "Parrot", "Pegasus", "Procoptodon",
    "Scorpion", "Titanoscorpius", "Seahorse", "Sir-5rM8", "Thylacoleo",
    "Thorny Dragon", "Tidepup", "Unicorn", "Woolly Rhino"
  ],
  C: [
    "Achatina", "Araneo", "Carbonemys", "Cat", "Featherlight", "Hesperornis",
    "Iguanodon", "Lystrosaurus", "Pachy", "Pegomastax", "Parasaur", "Pteranodon",
    "Queen Bee", "Raptor", "Sabertooth", "Shinehorn", "Shoulder Pets",
    "Stegosaurus", "Triceratops"
  ]
};

const TIER_VALUES = { Legendary: 20000, S: 15000, A: 10000, B: 4000, C: 2000 } as const;
const ALIASES: Record<string, string> = {
  griffin: "Gryphon",
  gryffon: "Gryphon",
  "griffin gryphon": "Gryphon",
  "gryphon griffin": "Gryphon",
  spinosaurus: "Spino",
  magmasaurus: "Magmasaur",
  trike: "Triceratops",
  "fire wyvern": "Wyvern",
  "poison wyvern": "Wyvern",
  "lightning wyvern": "Wyvern",
  "maewing maeguana": "Maewing",
  "scorpion titanoscorpius": "Scorpion",
  "titanoscorpius scorpion": "Scorpion",
  "shoulder pet": "Shoulder Pets",
  "shoulder pets": "Shoulder Pets",
  zaldrir: "Zaldrir Dragon",
  "zaldrir dragon": "Zaldrir Dragon",
  "rockdrake": "Rock Drake",
  "icewyvern": "Ice Wyvern",
  "grandtortugar": "Grand Tortugar",
  "sir 5rm8": "Sir-5rM8"
};

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

const LOOKUP = new Map<string, { creatureName: string; tier: RuneBoundCreatureTier }>();
for (const [tier, names] of Object.entries(CREATURES) as [RuneBoundCreatureTier, string[]][]) {
  for (const creatureName of names) LOOKUP.set(normalize(creatureName), { creatureName, tier });
}
for (const [alias, canonical] of Object.entries(ALIASES)) {
  const match = LOOKUP.get(normalize(canonical));
  if (match) LOOKUP.set(normalize(alias), match);
}

export function getRuneBoundCreatureTier(input: string): RuneBoundCreatureMatch | null {
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 80) return null;

  let candidate = trimmed;
  let tek = false;
  let variant: string | null = null;

  const prefixPatterns: Array<[RegExp, string, boolean]> = [
    [/^(?:tek)[\s_-]+/i, "Tek", true],
    [/^(?:s)[\s_-]+/i, "S-Dino", false],
    [/^(?:shiny)[\s_-]+/i, "Shiny", false],
    [/^(?:aberrant)[\s_-]+/i, "Aberrant", false],
    [/^(?:skeletal)[\s_-]+/i, "Skeletal", false],
    [/^(?:x)[\s_-]+/i, "X-creature", false]
  ];
  for (const [pattern, label, isTek] of prefixPatterns) {
    if (pattern.test(candidate)) {
      candidate = candidate.replace(pattern, "").trim();
      variant = label;
      tek = isTek;
      break;
    }
  }

  if (!variant) {
    const suffixPatterns: Array<[RegExp, string, boolean]> = [
      [/\s*\(\s*tek\s*\)$/i, "Tek", true],
      [/\s*\btek\s*$/i, "Tek", true],
      [/\s*\(\s*s[- ]?dino\s*\)$/i, "S-Dino", false],
      [/\s*\(\s*shiny\s*\)$/i, "Shiny", false],
      [/\s*\(\s*aberrant\s*\)$/i, "Aberrant", false],
      [/\s*\(\s*skeletal\s*\)$/i, "Skeletal", false]
    ];
    for (const [pattern, label, isTek] of suffixPatterns) {
      if (pattern.test(candidate)) {
        candidate = candidate.replace(pattern, "").trim();
        variant = label;
        tek = isTek;
        break;
      }
    }
  }

  const normalized = normalize(candidate);
  const match = LOOKUP.get(normalized);
  if (!match) return null;

  return {
    inputName: trimmed,
    creatureName: match.creatureName,
    tier: match.tier,
    tierValue: TIER_VALUES[match.tier],
    tek,
    variant
  };
}

export function listRuneBoundCreatures(): Array<{ name: string; tier: RuneBoundCreatureTier }> {
  return (Object.entries(CREATURES) as [RuneBoundCreatureTier, string[]][])
    .flatMap(([tier, names]) => names.map(name => ({ name, tier })));
}
