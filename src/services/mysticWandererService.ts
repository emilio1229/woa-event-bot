import { prisma } from "../database/prisma.js";

export const MYSTIC_WANDERER_CATEGORIES = ["banter", "random", "recognition", "mystery"] as const;
export type MysticWandererCategory = typeof MYSTIC_WANDERER_CATEGORIES[number];

export type MysticWandererSettings = {
  guildId: string;
  enabled: boolean;
  channelIds: string[];
  summonChannelIds: string[];
  dailyLimit: number;
  cooldownMinutes: number;
  interactionTypes: string[];
  dailyKey: string | null;
  dailyCount: number;
  lastAppearanceAt: Date | null;
  recentMessages: string[];
};

const DEFAULTS = {
  enabled: false,
  channelIds: [] as string[],
  summonChannelIds: [] as string[],
  dailyLimit: 3,
  cooldownMinutes: 60,
  interactionTypes: [...MYSTIC_WANDERER_CATEGORIES],
  dailyKey: null as string | null,
  dailyCount: 0,
  lastAppearanceAt: null as Date | null,
  recentMessages: [] as string[]
};

const cache = new Map<string, { value: MysticWandererSettings; expiresAt: number }>();
const CACHE_MS = 30_000;

function normalize(row: MysticWandererSettings): MysticWandererSettings {
  return {
    ...row,
    channelIds: [...row.channelIds],
    summonChannelIds: [...row.summonChannelIds],
    interactionTypes: row.interactionTypes.filter(value => MYSTIC_WANDERER_CATEGORIES.includes(value as MysticWandererCategory)),
    recentMessages: [...row.recentMessages]
  };
}

export async function getMysticWandererSettings(guildId: string): Promise<MysticWandererSettings> {
  const cached = cache.get(guildId);
  if (cached && cached.expiresAt > Date.now()) return normalize(cached.value);

  const row = await prisma.mysticWandererSettings.findUnique({ where: { guildId } });
  const value = row ? normalize(row) : { guildId, ...DEFAULTS };
  cache.set(guildId, { value, expiresAt: Date.now() + CACHE_MS });
  return normalize(value);
}

export async function updateMysticWandererSettings(
  guildId: string,
  patch: Partial<Pick<MysticWandererSettings, "enabled" | "channelIds" | "summonChannelIds" | "dailyLimit" | "cooldownMinutes" | "interactionTypes">>
): Promise<MysticWandererSettings> {
  const current = await getMysticWandererSettings(guildId);
  const next = {
    enabled: patch.enabled ?? current.enabled,
    channelIds: patch.channelIds ?? current.channelIds,
    summonChannelIds: patch.summonChannelIds ?? current.summonChannelIds,
    dailyLimit: patch.dailyLimit ?? current.dailyLimit,
    cooldownMinutes: patch.cooldownMinutes ?? current.cooldownMinutes,
    interactionTypes: patch.interactionTypes ?? current.interactionTypes
  };
  const row = await prisma.mysticWandererSettings.upsert({
    where: { guildId },
    create: { guildId, ...DEFAULTS, ...next },
    update: next
  });
  const value = normalize(row);
  cache.set(guildId, { value, expiresAt: Date.now() + CACHE_MS });
  return value;
}

export async function claimMysticWandererAppearance(guildId: string, channelId: string): Promise<boolean> {
  const settings = await getMysticWandererSettings(guildId);
  if (!settings.enabled || !settings.channelIds.includes(channelId)) return false;

  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  await prisma.mysticWandererSettings.updateMany({
    where: { guildId, OR: [{ dailyKey: null }, { dailyKey: { not: today } }] },
    data: { dailyKey: today, dailyCount: 0 }
  });

  const result = await prisma.mysticWandererSettings.updateMany({
    where: {
      guildId,
      enabled: true,
      channelIds: { has: channelId },
      dailyKey: today,
      dailyCount: { lt: settings.dailyLimit },
      OR: [{ lastAppearanceAt: null }, { lastAppearanceAt: { lte: new Date(now.getTime() - settings.cooldownMinutes * 60_000) } }]
    },
    data: { dailyCount: { increment: 1 }, lastAppearanceAt: now }
  });
  cache.delete(guildId);
  return result.count === 1;
}

export function invalidateMysticWandererSettings(guildId: string) {
  cache.delete(guildId);
}
