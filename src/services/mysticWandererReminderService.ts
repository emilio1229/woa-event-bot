import type { Client } from "discord.js";
import { raffleStore } from "../raffleStore.js";
import { bountyStore } from "../utils/bountyStore.js";
import { getMysticWandererSettings } from "./mysticWandererService.js";
import { logError } from "../utils/logger.js";

const CHECK_INTERVAL_MS = 15 * 60_000;
const FIRST_REMINDER_MIN_MS = 45 * 60_000;
const FIRST_REMINDER_MAX_MS = 90 * 60_000;
const REPEAT_REMINDER_MIN_MS = 6 * 60 * 60_000;
const REPEAT_REMINDER_MAX_MS = 8 * 60 * 60_000;
const RETRY_DELAY_MS = 30 * 60_000;

const nextReminderAt = new Map<string, number>();
let loopStarted = false;
let checkInProgress = false;

function randomBetween(min: number, max: number): number {
  return Math.floor(min + Math.random() * (max - min + 1));
}

function reminderMessage(raffleName: string | null, bountyCount: number): string {
  if (raffleName && bountyCount > 0) {
    const lines = [
      `A little word from your wandering friend: **${raffleName}** is still open, and the Hunt Board has **${bountyCount} active ${bountyCount === 1 ? "bounty" : "bounties"}** waiting. If you've been meaning to enter or take on a hunt, have a look in **/realm**. ✨`,
      `Traveler, before I wander off again — **${raffleName}** is still accepting entries, and there are **${bountyCount} active ${bountyCount === 1 ? "bounty" : "bounties"}** on the Hunt Board. Your next adventure may be waiting in **/realm**. 📜`
    ];
    return lines[Math.floor(Math.random() * lines.length)];
  }

  if (raffleName) {
    const lines = [
      `Just passing through with a friendly reminder: **${raffleName}** is still open! If you haven't entered yet, the Raffle Chamber is waiting in **/realm**. 🎟️`,
      `A little Realm reminder from me: **${raffleName}** is still running. Don't let a good prize pass you by — take a peek in the Raffle Chamber through **/realm**. ✨`
    ];
    return lines[Math.floor(Math.random() * lines.length)];
  }

  const lines = [
    `The Hunt Board still has **${bountyCount} active ${bountyCount === 1 ? "bounty" : "bounties"}** waiting for brave travelers. Fancy a challenge? You'll find the details in **/realm**. 📜`,
    `A friendly nudge from the road: there are **${bountyCount} active ${bountyCount === 1 ? "bounty" : "bounties"}** on the Hunt Board. Your next hunt may be calling! Take a look through **/realm**. 🧭`
  ];
  return lines[Math.floor(Math.random() * lines.length)];
}

async function checkGuild(client: Client, guildId: string): Promise<void> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    nextReminderAt.delete(guildId);
    return;
  }

  const settings = await getMysticWandererSettings(guildId);
  if (!settings.enabled) {
    nextReminderAt.delete(guildId);
    return;
  }

  const [raffle, bounties] = await Promise.all([
    raffleStore.getActive(guildId),
    bountyStore.getActive(guildId)
  ]);
  const activeRaffle = raffle && !raffle.ended && raffle.endsAt > Date.now() ? raffle : undefined;
  const bountyCount = bounties.length;

  if (!activeRaffle && bountyCount === 0) {
    nextReminderAt.delete(guildId);
    return;
  }

  // Mirror the Wanderer's existing channel rules exactly: configured schedules
  // replace the fallback channel list, and only enabled schedule channels qualify.
  const approvedChannelIds = settings.schedules.length
    ? [...new Set(settings.schedules.filter(schedule => schedule.enabled).flatMap(schedule => schedule.channelIds))]
    : [...new Set(settings.channelIds)];

  if (!approvedChannelIds.length) return;

  const now = Date.now();
  const dueAt = nextReminderAt.get(guildId);
  if (!dueAt) {
    nextReminderAt.set(guildId, now + randomBetween(FIRST_REMINDER_MIN_MS, FIRST_REMINDER_MAX_MS));
    return;
  }
  if (now < dueAt) return;

  const shuffledIds = [...approvedChannelIds].sort(() => Math.random() - 0.5);
  for (const channelId of shuffledIds) {
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || !("send" in channel) || typeof channel.send !== "function") continue;

    try {
      await channel.send({
        content: reminderMessage(activeRaffle?.name ?? null, bountyCount),
        allowedMentions: { parse: [] }
      });
      nextReminderAt.set(guildId, now + randomBetween(REPEAT_REMINDER_MIN_MS, REPEAT_REMINDER_MAX_MS));
      return;
    } catch {
      // Try another explicitly approved channel if this one is no longer writable.
    }
  }

  // Retry later if every approved channel is unavailable; never fall back to an unapproved channel.
  nextReminderAt.set(guildId, now + RETRY_DELAY_MS);
}

export function startMysticWandererReminderLoop(client: Client): void {
  if (loopStarted) return;
  loopStarted = true;

  const check = async () => {
    if (checkInProgress) return;
    checkInProgress = true;
    try {
      for (const guild of client.guilds.cache.values()) {
        try {
          await checkGuild(client, guild.id);
        } catch (error) {
          logError("Mystic Wanderer community reminder check failed.", error, { guildId: guild.id });
        }
      }
    } finally {
      checkInProgress = false;
    }
  };

  void check();
  setInterval(() => { void check(); }, CHECK_INTERVAL_MS);
}
