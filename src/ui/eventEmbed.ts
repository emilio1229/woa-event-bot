import { EmbedBuilder } from "discord.js";
import type { EventRecord } from "../services/eventTypes.js";
import { getEventRsvpSummary } from "../services/eventService.js";
import { formatDiscordTimestamp } from "../utils/time.js";

export function buildEventEmbed(event: EventRecord, notificationRoleId?: string | null): EmbedBuilder {
  const rsvpSummary = getEventRsvpSummary(event);
  const going = Object.keys(event.rsvps).filter(userId => event.rsvps[userId] === "going");
  const goingList = going.length > 0 ? going.map(userId => `<@${userId}>`).join("\n").slice(0, 1024) : "No Wizards have marked their attendance yet."; 
  return new EmbedBuilder()
    .setColor(0x542080)
    .setAuthor({ name: "✦ WIZARDS, WARLOCKS & WITCHES  /  THE EVENT HALL" })
    .setTitle(`🏛️ ${event.title}`)
    .setDescription("*A new gathering has been inscribed in the Realm's ledger.*\n\n" + (event.description || "The details of this gathering will be revealed by its host."))
    .addFields(
      { name: "👑 HOST", value: `<@${event.hostId}>`, inline: true },
      { name: "🕰️ GATHERING BEGINS", value: formatDiscordTimestamp(event.startAtUnix, "F"), inline: true },
      { name: "⌛ COUNTDOWN", value: formatDiscordTimestamp(event.startAtUnix, "R"), inline: true },
      ...(notificationRoleId ? [{ name: "🔔 SUMMONED ROLE", value: `<@&${notificationRoleId}>`, inline: true }] : []),
      { name: `🟢 ATTENDANCE • ${rsvpSummary.going}`, value: goingList, inline: false },
      { name: "📜 HOST'S NOTES", value: (event.notes ?? "").replace(/^\[ENDED\]\s*/, "") || "No additional runes were inscribed for this gathering.", inline: false }
    )
    .setFooter({ text: "THE WIZARDS OF ARK  ✦  THE EVENT HALL AWAITS" });
}

export function buildEventRsvpConfirmation(): string {
  return "🜂 Your sigil is now marked as **Going** for this gathering.";
}
