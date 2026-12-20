import { createHash } from "node:crypto";
import { prisma } from "../database/prisma.js";

export const COMMUNITY_XP = {
  message: 5,
  attachmentBonus: 2,
  messageDiminished: 2,
  messageMinimum: 1,
  dailyFullRateMessages: 25,
  dailyReducedRateMessages: 75
} as const;

export const COMMUNITY_TIERS = [
  { name: "Initiate", min: 1, max: 10 },
  { name: "Apprentice", min: 11, max: 20 },
  { name: "Spellcaster", min: 21, max: 30 },
  { name: "Arcanist", min: 31, max: 40 },
  { name: "Enchanter", min: 41, max: 50 },
  { name: "Magister", min: 51, max: 60 },
  { name: "Archmage", min: 61, max: 70 },
  { name: "Ascendant", min: 71, max: 85 },
  { name: "Eternal", min: 86, max: 100 }
] as const;

export function xpRequiredForLevel(level: number): number {
  if (level <= 1) return 0;
  return Math.round(500000 * Math.pow((level - 1) / 99, 1.85));
}

export function getLevelProgress(totalXp: number | bigint) {
  const lifetimeXp = Math.max(0, Number(totalXp));
  let low = 1;
  let high = 2;

  while (xpRequiredForLevel(high) <= lifetimeXp) {
    low = high;
    high *= 2;
  }

  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (xpRequiredForLevel(middle) <= lifetimeXp) low = middle;
    else high = middle;
  }

  const level = low;
  const currentLevelXp = xpRequiredForLevel(level);
  const nextLevelXp = xpRequiredForLevel(level + 1);
  const earned = Math.max(0, lifetimeXp - currentLevelXp);
  const needed = Math.max(1, nextLevelXp - currentLevelXp);
  return {
    level,
    currentLevelXp,
    nextLevelXp,
    earned,
    needed,
    remaining: Math.max(0, nextLevelXp - lifetimeXp),
    percent: Math.min(99, Math.floor((earned / needed) * 100)),
    tier: COMMUNITY_TIERS.find(item => level >= item.min && level <= item.max)?.name ?? COMMUNITY_TIERS[COMMUNITY_TIERS.length - 1].name
  };
}

export function currentPeriodStart(period: "month" | "week", now = new Date()) {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  if (period === "month") start.setUTCDate(1);
  else {
    const day = start.getUTCDay();
    start.setUTCDate(start.getUTCDate() - ((day + 6) % 7));
  }
  return start;
}

export async function ensureCommunityProfile(guildId: string, userId: string) {
  return prisma.woACommunityProfile.upsert({
    where: { guildId_userId: { guildId, userId } },
    create: { guildId, userId },
    update: {}
  });
}

export async function recordCommunityMessage(message: {
  id: string;
  guildId: string;
  userId: string;
  content: string;
  attachments: Array<{ name: string; size: number; contentType: string | null }>;
}) {
  const normalized = message.content.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  if (!normalized && message.attachments.length === 0) return false;
  const attachmentSignature = message.attachments
    .map(item => [item.name.toLowerCase(), item.size, item.contentType ?? ""].join(":"))
    .sort()
    .join("|");
  const fingerprint = createHash("sha256")
    .update(normalized + "::" + attachmentSignature)
    .digest("hex");
  const dayKey = new Date().toISOString().slice(0, 10);

  try {
    await prisma.$transaction(async tx => {
      const dailyMessages = await tx.woACommunityXpTransaction.count({
        where: { guildId: message.guildId, userId: message.userId, source: "message", createdAt: { gte: new Date(dayKey + "T00:00:00.000Z") } }
      });
      const base = dailyMessages < COMMUNITY_XP.dailyFullRateMessages
        ? COMMUNITY_XP.message
        : dailyMessages < COMMUNITY_XP.dailyReducedRateMessages
          ? COMMUNITY_XP.messageDiminished
          : COMMUNITY_XP.messageMinimum;
      const amount = base + (message.attachments.length > 0 ? COMMUNITY_XP.attachmentBonus : 0);
      await tx.woACommunityXpTransaction.create({
        data: {
          id: message.id,
          sourceKey: "message:" + message.id,
          guildId: message.guildId,
          userId: message.userId,
          amount,
          source: "message",
          details: message.attachments.length > 0 ? "Community chat and shared media" : "Community conversation",
          fingerprint,
          dayKey
        }
      });
      await tx.woACommunityProfile.upsert({
        where: { guildId_userId: { guildId: message.guildId, userId: message.userId } },
        create: { guildId: message.guildId, userId: message.userId, totalXp: BigInt(amount) },
        update: { totalXp: { increment: BigInt(amount) } }
      });
    });
    return true;
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return false;
    throw error;
  }
}

async function getNames(guildId: string, userIds: string[]) {
  if (!userIds.length) return new Map<string, string>();
  const members = await prisma.discordMember.findMany({
    where: { guildId, discordUserId: { in: userIds } },
    select: { discordUserId: true, displayName: true, username: true }
  });
  return new Map(members.map(member => [member.discordUserId, member.displayName || member.username]));
}

export async function recordCommunityReaction(input: { guildId: string; userId: string; reactorId: string }) {
  if (input.userId === input.reactorId) return false;
  const dayKey = new Date().toISOString().slice(0, 10);
  const sourceKey = "reaction:" + input.guildId + ":" + input.userId + ":" + input.reactorId + ":" + dayKey;
  try {
    await prisma.$transaction(async tx => {
      await tx.woACommunityXpTransaction.create({
        data: {
          id: sourceKey,
          sourceKey,
          guildId: input.guildId,
          userId: input.userId,
          amount: 1,
          source: "reaction",
          details: "Reaction from a community member"
        }
      });
      await tx.woACommunityProfile.upsert({
        where: { guildId_userId: { guildId: input.guildId, userId: input.userId } },
        create: { guildId: input.guildId, userId: input.userId, totalXp: BigInt(1) },
        update: { totalXp: { increment: BigInt(1) } }
      });
    });
    return true;
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return false;
    throw error;
  }
}

export async function getCommunityProfile(guildId: string, userId: string) {
  const profile = await ensureCommunityProfile(guildId, userId);
  const monthStart = currentPeriodStart("month");
  const weekStart = currentPeriodStart("week");
  const [monthly, weekly, recent, member, lifetimeRank, monthlyRank] = await Promise.all([
    prisma.woACommunityXpTransaction.aggregate({ where: { guildId, userId, createdAt: { gte: monthStart } }, _sum: { amount: true } }),
    prisma.woACommunityXpTransaction.aggregate({ where: { guildId, userId, createdAt: { gte: weekStart } }, _sum: { amount: true } }),
    prisma.woACommunityXpTransaction.findMany({ where: { guildId, userId }, orderBy: { createdAt: "desc" }, take: 8 }),
    prisma.discordMember.findUnique({ where: { guildId_discordUserId: { guildId, discordUserId: userId } }, select: { displayName: true, username: true, avatarUrl: true } }),
    prisma.woACommunityProfile.count({ where: { guildId, totalXp: { gt: profile.totalXp } } }),
    prisma.woACommunityXpTransaction.groupBy({
      by: ["userId"],
      where: { guildId, createdAt: { gte: monthStart } },
      _sum: { amount: true }
    })
  ]);
  const progress = getLevelProgress(profile.totalXp);
  const tierTitle = progress.tier;
  return {
    profile,
    progress,
    name: member?.displayName || member?.username || "WoA Member",
    avatarUrl: member?.avatarUrl ?? null,
    monthlyXp: monthly._sum.amount ?? 0,
    weeklyXp: weekly._sum.amount ?? 0,
    lifetimeRank: profile.totalXp > 0 ? lifetimeRank + 1 : null,
    monthlyRank: (monthly._sum.amount ?? 0) > 0 ? monthlyRank.filter(row => (row._sum.amount ?? 0) > (monthly._sum.amount ?? 0)).length + 1 : null,
    title: profile.selectedTitle || tierTitle,
    recent
  };
}

export async function getCommunityLeaderboard(guildId: string, period: "lifetime" | "month" | "week") {
  if (period === "lifetime") {
    const profiles = await prisma.woACommunityProfile.findMany({
      where: { guildId, totalXp: { gt: BigInt(0) } },
      orderBy: [{ totalXp: "desc" }, { updatedAt: "asc" }],
      take: 10
    });
    const names = await getNames(guildId, profiles.map(profile => profile.userId));
    return profiles.map(profile => ({
      userId: profile.userId,
      name: names.get(profile.userId) ?? "WoA Member",
      xp: profile.totalXp,
      level: getLevelProgress(profile.totalXp).level,
      title: profile.selectedTitle || getLevelProgress(profile.totalXp).tier
    }));
  }
  const start = currentPeriodStart(period);
  const rows = await prisma.woACommunityXpTransaction.groupBy({
    by: ["userId"],
    where: { guildId, createdAt: { gte: start } },
    _sum: { amount: true },
    orderBy: { _sum: { amount: "desc" } },
    take: 10
  });
  const names = await getNames(guildId, rows.map(row => row.userId));
  const profiles = await prisma.woACommunityProfile.findMany({
    where: { guildId, userId: { in: rows.map(row => row.userId) } }
  });
  const byUser = new Map(profiles.map(profile => [profile.userId, profile]));
  return rows.map(row => {
    const profile = byUser.get(row.userId);
    const totalXp = profile?.totalXp ?? 0;
    const progress = getLevelProgress(totalXp);
    return {
      userId: row.userId,
      name: names.get(row.userId) ?? "WoA Member",
      xp: row._sum.amount ?? 0,
      level: progress.level,
      title: profile?.selectedTitle || progress.tier
    };
  });
}

export async function getCommunityXpBreakdown(guildId: string, userId: string) {
  const rows = await prisma.woACommunityXpTransaction.groupBy({
    by: ["source"],
    where: { guildId, userId },
    _sum: { amount: true },
    _count: { _all: true }
  });
  return rows.map(row => ({ source: row.source, xp: row._sum.amount ?? 0, awards: row._count._all }));
}

export function getUnlockedCommunityTitles(totalXp: number | bigint) {
  const lifetimeXp = Number(totalXp);
  const progress = getLevelProgress(totalXp);
  const tierTitles = COMMUNITY_TIERS.filter(tier => progress.level >= tier.min).map(tier => tier.name);
  const achievementTitles = [
    ...(lifetimeXp >= 1000 ? ["Finding Your Feet"] : []),
    ...(lifetimeXp >= 5000 ? ["A Familiar Face"] : []),
    ...(lifetimeXp >= 25000 ? ["Dedicated"] : []),
    ...(lifetimeXp >= 75000 ? ["Veteran of WoA"] : []),
    ...(progress.level >= 75 ? ["Beyond the Veil"] : [])
  ];
  return [...new Set([...tierTitles, ...achievementTitles])];
}

export async function setCommunityDisplayTitle(guildId: string, userId: string, title: string) {
  const profile = await ensureCommunityProfile(guildId, userId);
  if (!getUnlockedCommunityTitles(profile.totalXp).includes(title)) return false;
  await prisma.woACommunityProfile.update({
    where: { guildId_userId: { guildId, userId } },
    data: { selectedTitle: title }
  });
  return true;
}

export async function archivePreviousMonthCommunityChampion() {
  const monthStart = currentPeriodStart("month");
  const previousStart = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() - 1, 1));
  const monthKey = previousStart.toISOString().slice(0, 7);
  const guilds = await prisma.woACommunityProfile.findMany({ distinct: ["guildId"], select: { guildId: true } });
  for (const { guildId } of guilds) {
    const existing = await prisma.woACommunityMonthlyChampion.findUnique({
      where: { guildId_monthKey: { guildId, monthKey } }
    });
    if (existing) continue;
    const winner = await prisma.woACommunityXpTransaction.groupBy({
      by: ["userId"],
      where: { guildId, createdAt: { gte: previousStart, lt: monthStart } },
      _sum: { amount: true },
      orderBy: { _sum: { amount: "desc" } },
      take: 1
    });
    const top = winner[0];
    if (!top) continue;
    const names = await getNames(guildId, [top.userId]);
    await prisma.woACommunityMonthlyChampion.create({
      data: {
        guildId,
        monthKey,
        userId: top.userId,
        displayName: names.get(top.userId) ?? "WoA Member",
        xp: top._sum.amount ?? 0
      }
    }).catch(error => {
      if (!(typeof error === "object" && error !== null && "code" in error && error.code === "P2002")) throw error;
    });
  }
}

export async function getCommunityMonthlyChampions(guildId: string) {
  return prisma.woACommunityMonthlyChampion.findMany({
    where: { guildId },
    orderBy: { monthKey: "desc" },
    take: 12
  });
}

export async function getCommunityHallOfLegends(guildId: string) {
  const profiles = await prisma.woACommunityProfile.findMany({
    where: { guildId, totalXp: { gte: BigInt(xpRequiredForLevel(100)) } },
    orderBy: { totalXp: "desc" },
    take: 25
  });
  const names = await getNames(guildId, profiles.map(profile => profile.userId));
  return profiles.map(profile => ({
    userId: profile.userId,
    name: names.get(profile.userId) ?? "WoA Member",
    xp: profile.totalXp
  }));
}
