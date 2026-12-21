import { DateTime } from "luxon";
import { prisma } from "../database/prisma.js";

export const MYSTIC_WANDERER_CATEGORIES = ["banter", "random", "recognition", "mystery"] as const;
export type MysticWandererCategory = typeof MYSTIC_WANDERER_CATEGORIES[number];

export type MysticWandererSchedule = {
  id: string; name: string; enabled: boolean; channelIds: string[]; chancePercent: number;
};
export type MysticWandererSettings = {
  guildId: string; enabled: boolean; channelIds: string[]; summonChannelIds: string[];
  dailyLimit: number; cooldownMinutes: number; interactionTypes: string[]; timezone: string;
  attemptChance: number; schedules: MysticWandererSchedule[]; dailyKey: string | null;
  dailyCount: number; lastAppearanceAt: Date | null; recentMessages: string[];
};

const DEFAULTS = {
  enabled: false, channelIds: [] as string[], summonChannelIds: [] as string[], dailyLimit: 3,
  cooldownMinutes: 60, interactionTypes: [...MYSTIC_WANDERER_CATEGORIES], timezone: "UTC",
  attemptChance: 2, schedules: [] as MysticWandererSchedule[], dailyKey: null as string | null,
  dailyCount: 0, lastAppearanceAt: null as Date | null, recentMessages: [] as string[]
};
const cache = new Map<string, { value: MysticWandererSettings; expiresAt: number }>();
const CACHE_MS = 15_000;

function parseSchedules(value: unknown): MysticWandererSchedule[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): MysticWandererSchedule[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.name !== "string") return [];
    return [{
      id: row.id, name: row.name.slice(0, 50), enabled: row.enabled === true,
      channelIds: Array.isArray(row.channelIds) ? row.channelIds.filter((id): id is string => typeof id === "string").slice(0, 25) : [],
      chancePercent: Number.isInteger(row.chancePercent) ? Math.max(0, Math.min(100, row.chancePercent as number)) : 2
    }];
  });
}
function normalize(row: MysticWandererSettings): MysticWandererSettings {
  return {
    ...row, channelIds: [...row.channelIds], summonChannelIds: [...row.summonChannelIds],
    interactionTypes: row.interactionTypes.filter(value => MYSTIC_WANDERER_CATEGORIES.includes(value as MysticWandererCategory)),
    schedules: parseSchedules(row.schedules), recentMessages: [...row.recentMessages]
  };
}
export async function getMysticWandererSettings(guildId: string): Promise<MysticWandererSettings> {
  const cached = cache.get(guildId);
  if (cached && cached.expiresAt > Date.now()) return normalize(cached.value);
  const row = await prisma.mysticWandererSettings.findUnique({ where: { guildId } });
  const value = row ? normalize(row as unknown as MysticWandererSettings) : { guildId, ...DEFAULTS };
  cache.set(guildId, { value, expiresAt: Date.now() + CACHE_MS });
  return normalize(value);
}
export async function updateMysticWandererSettings(
  guildId: string,
  patch: Partial<Pick<MysticWandererSettings, "enabled" | "channelIds" | "summonChannelIds" | "dailyLimit" | "cooldownMinutes" | "interactionTypes" | "timezone" | "attemptChance" | "schedules">>
): Promise<MysticWandererSettings> {
  const current = await getMysticWandererSettings(guildId);
  const next = {
    enabled: patch.enabled ?? current.enabled, channelIds: patch.channelIds ?? current.channelIds,
    summonChannelIds: patch.summonChannelIds ?? current.summonChannelIds,
    dailyLimit: patch.dailyLimit ?? current.dailyLimit, cooldownMinutes: patch.cooldownMinutes ?? current.cooldownMinutes,
    interactionTypes: patch.interactionTypes ?? current.interactionTypes, timezone: patch.timezone ?? current.timezone,
    attemptChance: patch.attemptChance ?? current.attemptChance, schedules: patch.schedules ?? current.schedules
  };
  const row = await prisma.mysticWandererSettings.upsert({
    where: { guildId },
    create: { guildId, ...DEFAULTS, ...next, schedules: next.schedules as never },
    update: { ...next, schedules: next.schedules as never }
  });
  const value = normalize(row as unknown as MysticWandererSettings);
  cache.set(guildId, { value, expiresAt: Date.now() + CACHE_MS });
  return value;
}
export function getActiveMysticWandererSchedule(settings: MysticWandererSettings, channelId: string): MysticWandererSchedule | null {
  if (!settings.schedules.length) return null;
  return settings.schedules.find(schedule => schedule.enabled && schedule.channelIds.includes(channelId)) ?? null;
}
export async function claimMysticWandererAppearance(guildId: string, channelId: string): Promise<boolean> {
  const settings = await getMysticWandererSettings(guildId);
  if (!settings.enabled) return false;
  const now = new Date();
  const localDay = DateTime.fromJSDate(now, { zone: settings.timezone });
  if (!localDay.isValid) return false;
  const today = localDay.toISODate();
  if (!today) return false;
  await prisma.mysticWandererSettings.updateMany({
    where: { guildId, OR: [{ dailyKey: null }, { dailyKey: { not: today } }] },
    data: { dailyKey: today, dailyCount: 0 }
  });
  const allowed = settings.schedules.length
    ? Boolean(getActiveMysticWandererSchedule(settings, channelId, now))
    : settings.channelIds.includes(channelId);
  if (!allowed) return false;
  const result = await prisma.mysticWandererSettings.updateMany({
    where: {
      guildId, enabled: true, dailyKey: today, dailyCount: { lt: settings.dailyLimit },
      OR: [{ lastAppearanceAt: null }, { lastAppearanceAt: { lte: new Date(now.getTime() - settings.cooldownMinutes * 60_000) } }]
    },
    data: { dailyCount: { increment: 1 }, lastAppearanceAt: now }
  });
  cache.delete(guildId);
  return result.count === 1;
}
export function invalidateMysticWandererSettings(guildId: string) { cache.delete(guildId); }
