export const RUNEBOUND_TIERS = [
  { label: "C", value: 2000 },
  { label: "B", value: 4000 },
  { label: "A", value: 10000 },
  { label: "S", value: 15000 },
  { label: "Legendary", value: 20000 }
] as const;

export const RUNEBOUND_STAT_NAMES = [
  "Health", "Stamina", "Oxygen", "Food", "Weight", "Melee", "Speed", "Other stat"
] as const;

export const RUNEBOUND_BASE_BANDS = [
  [0, 0], [50, 813], [55, 1625], [60, 3250], [65, 4875],
  [70, 6500], [75, 8125], [80, 9750]
] as const;

export const RUNEBOUND_MUTATION_BANDS = [
  [0, 0], [2, 650], [12, 1625], [22, 3250], [42, 6500],
  [62, 9750], [82, 13000], [102, null]
] as const;

export type RuneBoundInput = {
  tier: number;
  tek: boolean;
  stats: number[];
  mutationPoints: number;
  otherFees: number;
};

export type RuneBoundFee = { label: string; amount: number | null };
export type RuneBoundResult = {
  tierLabel: string;
  tier: number;
  tek: boolean;
  fees: RuneBoundFee[];
  total: number | null;
  requiresCouncil: boolean;
};

function priceFromBands(bands: ReadonlyArray<readonly [number, number | null]>, value: number): number | null {
  let price: number | null = 0;
  for (const [start, amount] of bands) {
    if (value >= start) price = amount;
    else break;
  }
  return price;
}

function validateWholeNumber(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(label + " must be a non-negative whole number.");
  }
}

export function calculateRuneBoundPrice(input: RuneBoundInput): RuneBoundResult {
  const tier = RUNEBOUND_TIERS.find(item => item.value === input.tier);
  if (!tier) throw new RangeError("Choose a valid creature tier.");
  if (typeof input.tek !== "boolean") throw new TypeError("Choose Standard or Tek.");
  if (!Array.isArray(input.stats) || input.stats.length !== RUNEBOUND_STAT_NAMES.length) {
    throw new RangeError("Enter all eight base stats.");
  }
  input.stats.forEach((value, index) => validateWholeNumber(value, RUNEBOUND_STAT_NAMES[index]));
  validateWholeNumber(input.mutationPoints, "Mutation points");
  validateWholeNumber(input.otherFees, "Other fees");
  if (input.mutationPoints % 2 !== 0) throw new RangeError("Mutation points must be entered in steps of 2.");

  const mutationFee = priceFromBands(RUNEBOUND_MUTATION_BANDS, input.mutationPoints);
  const fees: RuneBoundFee[] = [
    { label: "Tier • " + tier.label, amount: tier.value },
    { label: "Tek variant", amount: input.tek ? 4000 : 0 },
    ...input.stats.map((value, index) => ({
      label: RUNEBOUND_STAT_NAMES[index],
      amount: priceFromBands(RUNEBOUND_BASE_BANDS, value)
    })),
    { label: "Mutation points", amount: mutationFee },
    { label: "Other fees", amount: input.otherFees }
  ];

  const requiresCouncil = mutationFee === null;
  const total = requiresCouncil
    ? null
    : fees.reduce((sum, fee) => sum + (fee.amount ?? 0), 0);

  return { tierLabel: tier.label, tier: tier.value, tek: input.tek, fees, total, requiresCouncil };
}
