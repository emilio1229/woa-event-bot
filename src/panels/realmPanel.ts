import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type ChannelSelectMenuInteraction,
  type Interaction,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction
} from "discord.js";
import { env } from "../config/env.js";
import { buildCommunityProgressHomeSummary, handleCommunityProgressInteraction } from "./communityProgressPanel.js";
import { notifyCouncilOfPendingApproval } from "../services/councilNotificationService.js";
import { DateTime, IANAZone } from "luxon";
import { raffleStore } from "../raffleStore.js";
import { buildActiveRaffleEmbed } from "../embedBuilder.js";
import { bountyStore } from "../utils/bountyStore.js";
import { getUpcomingEvents, getEventById, getEventRsvpSummary, updateEventRsvp } from "../services/eventService.js";
import { buildEventEmbed } from "../ui/eventEmbed.js";
import { buildEventRsvpButtons } from "../interactions/buttons/shared.js";
import { parseTime } from "../utils/timeParser.js";
import { cancelCommunityEvent, createCommunityEvent, getCommunityEvent, listApprovedCommunityEvents, listMyCommunityEvents, rsvpCommunityEvent, updateCommunityEventSubmission } from "../services/communityEventService.js";
import { createCommunityRaffle, listMyCommunityRaffles, getCommunityRaffle, updateCommunityRaffle, cancelCommunityRaffle } from "../services/communityRaffleService.js";

import { confirmHostDelivery, confirmWinnerReceipt, disputeDelivery } from "../services/giveawayDeliveryService.js";
import { calculateRuneBoundPrice, RUNEBOUND_TIERS } from "../services/runeBoundCalculator.js";
import { createRuneBoundApprovalRequest, listMyRuneBoundApprovals } from "../services/runeBoundApprovalService.js";
import { getRuneBoundCreatureTier, listRuneBoundCreatures } from "../services/runeBoundCreatureTiers.js";
import { runeBoundGuideHome, runeBoundGuideCategory, runeBoundGuideSection } from "../services/runeBoundMerchantGuide.js";
import { RUNEBOUND_SHOP_CATEGORIES, runeBoundShopItems, findRuneBoundShopItem, calculateRuneBoundShopPrice, type RuneBoundShopCategory } from "../services/runeBoundShopCalculator.js";

export const REALM_PREFIX = "woa:realm";

type CommunityEventDraft = { timezone: string; editId?: string };
const communityEventDrafts = new Map<string, CommunityEventDraft>();
const COMMUNITY_TIMEZONES = [
  ["Arizona / Phoenix", "America/Phoenix"], ["Pacific Time", "America/Los_Angeles"],
  ["Mountain Time", "America/Denver"], ["Central Time", "America/Chicago"],
  ["Eastern Time", "America/New_York"], ["Alaska", "America/Anchorage"],
  ["Hawaii", "Pacific/Honolulu"], ["Vancouver", "America/Vancouver"],
  ["Toronto", "America/Toronto"], ["Mexico City", "America/Mexico_City"],
  ["São Paulo", "America/Sao_Paulo"], ["UTC", "UTC"],
  ["United Kingdom", "Europe/London"], ["Central Europe", "Europe/Berlin"],
  ["Paris", "Europe/Paris"], ["Copenhagen", "Europe/Copenhagen"],
  ["South Africa", "Africa/Johannesburg"], ["Dubai", "Asia/Dubai"],
  ["India", "Asia/Kolkata"], ["Singapore", "Asia/Singapore"],
  ["Japan", "Asia/Tokyo"], ["South Korea", "Asia/Seoul"],
  ["Sydney", "Australia/Sydney"], ["Auckland", "Pacific/Auckland"]
] as const;

function communityDraftKey(guildId: string, userId: string) { return guildId + ":" + userId; }

function communityTimezonePicker(editId?: string) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(REALM_PREFIX + ":community:timezone" + (editId ? ":" + editId : ""))
    .setPlaceholder("Choose the timezone you are posting from")
    .setMinValues(1).setMaxValues(1)
    .addOptions(
      ...COMMUNITY_TIMEZONES.map(([label, value]) => ({ label, value, description: value })),
      { label: "Other IANA timezone…", value: "custom", description: "Enter a timezone such as America/Edmonton" }
    );
  return {
    embeds: [new EmbedBuilder().setColor(0x7B2CBF).setTitle("🌎 EVENT TIMEZONE")
      .setDescription("Choose the timezone you'll use when entering this event's date and time. Discord will show the saved event time in each viewer's local timezone.")],
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
      new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Events", REALM_PREFIX + ":events", ButtonStyle.Secondary))]
  };
}

function buildCustomCommunityTimezoneModal() {
  const modal = new ModalBuilder().setCustomId(REALM_PREFIX + ":community:timezone:custom").setTitle("Custom Event Timezone");
  const input = new TextInputBuilder().setCustomId("timezone").setLabel("IANA timezone").setPlaceholder("America/Edmonton").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(80);
  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  return modal;
}

async function getVisibleRaffles(interaction: ButtonInteraction) {
  const raffles = (await raffleStore.all()).filter(raffle => raffle.guildId === interaction.guild!.id && !raffle.ended && raffle.endsAt > Date.now());
  const member = await interaction.guild!.members.fetch(interaction.user.id).catch(() => null);
  return raffles.filter(raffle => raffle.hostId === interaction.user.id || !raffle.tagRole || member?.roles.cache.has(raffle.tagRole));
}

async function showRaffles(interaction: ButtonInteraction) {
  const raffles = await getVisibleRaffles(interaction);
  const embed = new EmbedBuilder().setTitle("🎟️ ACTIVE COMMUNITY GIVEAWAYS").setFooter({ text: "The Wizards of Ark • Raffle Chamber" });
  const components: ActionRowBuilder<ButtonBuilder>[] = [];
  if (!raffles.length) embed.setDescription("There are no active community giveaways available to you right now. Check back when the Council opens the next one.");
  else {
    embed.setDescription(raffles.slice(0, 10).map((raffle, index) => `**${index + 1}. ${raffle.name || "Unnamed Giveaway"}**\n🎁 ${raffle.prize}\n👥 ${raffle.entries.length} entries • Ends <t:${Math.floor(raffle.endsAt / 1000)}:R>`).join("\n\n"));
    for (const raffle of raffles.slice(0, 4)) if (raffle.messageId) components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setLabel(`🎟️ Open ${raffle.name || "Giveaway"}`.slice(0, 80)).setStyle(ButtonStyle.Link).setURL(`https://discord.com/channels/${raffle.guildId}/${raffle.channelId}/${raffle.messageId}`)));
  }
  components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("🎁 Host a Giveaway", `${REALM_PREFIX}:community-raffle:create`), button("📋 My Giveaways", `${REALM_PREFIX}:community-raffle:mine`, ButtonStyle.Secondary), button("◀ Realm", `${REALM_PREFIX}:home`, ButtonStyle.Secondary)));
  await interaction.update({ embeds: [embed], components });
}

async function showBounties(interaction: ButtonInteraction) {
  const bounties = await bountyStore.getActive(interaction.guild!.id);
  const embed = new EmbedBuilder().setTitle("📜 THE BOUNTY BOARD").setFooter({ text: "The Wizards of Ark • Weekly Hunt" });
  if (!bounties.length) embed.setDescription("No active bounties are posted right now. The Council will inscribe the next hunt soon.");
  else embed.setDescription(bounties.slice(0, 5).map((bounty, index) => `**${index + 1}. Weekly Hunt**\n${bounty.dinos.map((dino, i) => `• **${dino}** — ${bounty.stats[i] ?? "Any stat"} ▸ 40–50`).join("\n")}${bounty.bonus ? `\n⚡ **Bonus:** ${bounty.bonus}` : ""}\n🗓️ Posted <t:${Math.floor(bounty.createdAt / 1000)}:R>`).join("\n\n"));
  await interaction.update({ embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Realm", `${REALM_PREFIX}:home`, ButtonStyle.Secondary))] });
}

async function showEvents(interaction: ButtonInteraction, notice?: string) {
  const guildId = interaction.guild!.id;
  const [events, communityEvents] = await Promise.all([getUpcomingEvents(guildId, 10), listApprovedCommunityEvents(guildId, 10)]);
  const embed = new EmbedBuilder().setColor(0x7B2CBF).setTitle("🏆 UPCOMING GATHERINGS").setFooter({ text: "The Wizards of Ark • Event Hall" });
  const standard = events.slice(0, 3).map((event, index) =>
    "**" + (index + 1) + ". " + event.title + "**\n🗓️ <t:" + event.startAtUnix + ":F> • 🌎 " + event.timezone + "\n📖 " + (event.description || "No description provided.") + "\n🟢 Going: **" + getEventRsvpSummary(event).going + "**" + (event.notes ? "\n📝 " + event.notes : ""));
  const community = communityEvents.slice(0, 4).map((event, index) => {
    const goingUsers = Object.entries(event.rsvps).filter(([, state]) => state === "going").map(([userId]) => userId);
    const waitlistUsers = Object.entries(event.rsvps).filter(([, state]) => state === "waitlist").map(([userId]) => userId);
    const formatAttendees = (userIds: string[]) => {
      const visible = userIds.slice(0, 12).map(userId => "<@" + userId + ">").join(", ");
      return visible + (userIds.length > 12 ? " +" + (userIds.length - 12) + " more" : "");
    };
    const going = formatAttendees(goingUsers) || "No one yet";
    const waitlist = formatAttendees(waitlistUsers) || "None";
    return "**🌿 Community " + (index + 1) + ". " + event.title + "**\n🗺️ " + event.mapLocation + " • " + event.category +
      "\n🗓️ <t:" + event.startAtUnix + ":F> • 🌎 " + event.timezone + "\n📖 " + event.description +
      "\n👥 Going (" + goingUsers.length + (event.capacity ? "/" + event.capacity : "") + "): " + going +
      "\n🕒 Waitlist (" + waitlistUsers.length + "): " + waitlist;
  });
  embed.setDescription(["Browse WoA gatherings and player-hosted events. Community submissions are reviewed by the Council before appearing here.", notice, ...standard, ...community].filter(Boolean).join("\n\n").slice(0, 4000));
  const components: ActionRowBuilder<ButtonBuilder>[] = [];
  const eventButtons: ButtonBuilder[] = [];
  for (let i = 0; i < Math.min(events.length, 3); i += 1) {
    eventButtons.push(button(("🜂 Going: " + events[i].title).slice(0, 80), REALM_PREFIX + ":event:going:" + events[i].id, ButtonStyle.Success));
  }
  for (let i = 0; i < Math.min(communityEvents.length, 4); i += 1) {
    const event = communityEvents[i];
    const state = event.rsvps[interaction.user.id];
    const label = state ? (state === "waitlist" ? "Leave waitlist" : "Leave event") : "RSVP";
    eventButtons.push(button(("🌿 " + label + ": " + event.title).slice(0, 80), REALM_PREFIX + ":community:rsvp:" + event.id, state ? ButtonStyle.Secondary : ButtonStyle.Success));
  }
  for (let i = 0; i < eventButtons.length; i += 5) {
    components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(...eventButtons.slice(i, i + 5)));
  }
  components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    button("➕ Create Event", REALM_PREFIX + ":community:create"),
    button("📋 My Events", REALM_PREFIX + ":community:mine", ButtonStyle.Secondary),
    button("◀ Realm", REALM_PREFIX + ":home", ButtonStyle.Secondary)
  ));
  await interaction.update({ embeds: [embed], components });
}

async function showMyCommunityEvents(interaction: ButtonInteraction, notice?: string) {
  const events = await listMyCommunityEvents(interaction.guild!.id, interaction.user.id);
  const lines = events.map(event => {
    const status = event.status === "pending" ? "🕒 Awaiting Council review" : event.status === "changes_requested" ? "📝 Changes requested" + (event.reviewNote ? ": " + event.reviewNote : "") : event.status === "rejected" ? "❌ Rejected" + (event.reviewNote ? ": " + event.reviewNote : "") : "✅ Approved and listed in Realm Events";
    return "**" + event.title + "** — " + status + "\n🗓️ <t:" + event.startAtUnix + ":F> • 🌎 " + event.timezone + " • " + event.mapLocation;
  });
  const embed = new EmbedBuilder().setColor(0x7B2CBF).setTitle("📋 MY COMMUNITY EVENTS")
    .setDescription([notice, lines.length ? lines.join("\n\n") : "You have no community events yet. Use **Create Event** to submit one for Council review."].filter(Boolean).join("\n\n").slice(0, 4000));
  const components: ActionRowBuilder<ButtonBuilder>[] = [];
  for (const event of events.slice(0, 3)) {
    const actions: ButtonBuilder[] = [];
    if (event.status !== "rejected") actions.push(button("✏️ Edit / Resubmit", REALM_PREFIX + ":community:edit:" + event.id, ButtonStyle.Secondary), button("✖ Cancel", REALM_PREFIX + ":community:cancel:" + event.id, ButtonStyle.Danger));
    if (!actions.length) actions.push(button("◀ Events", REALM_PREFIX + ":events", ButtonStyle.Secondary));
    components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(...actions));
  }
  components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("➕ Create Event", REALM_PREFIX + ":community:create"), button("◀ Events", REALM_PREFIX + ":events", ButtonStyle.Secondary)));
  await interaction.update({ embeds: [embed], components });
}

function buildCommunityRaffleModal(existing?: Awaited<ReturnType<typeof getCommunityRaffle>>) {
  const modal = new ModalBuilder().setCustomId(REALM_PREFIX + ":community-raffle:submit" + (existing ? ":" + existing.id : "")).setTitle(existing ? "Edit Giveaway Submission" : "Host a WoA Giveaway");
  const field = (id: string, label: string, placeholder: string, style = TextInputStyle.Short, required = true, value?: string) => { const input = new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(placeholder).setStyle(style).setRequired(required).setMaxLength(100); if (value) input.setValue(value.slice(0, style === TextInputStyle.Paragraph ? 1000 : 100)); return new ActionRowBuilder<TextInputBuilder>().addComponents(input); };
  modal.addComponents(field("name", "Giveaway name", "WoA Community Giveaway", TextInputStyle.Short, true, existing?.name), field("prize", "Prize", "Describe the prize clearly", TextInputStyle.Paragraph, true, existing?.prize), field("ends", "End time (UTC)", "e.g. in 2 hours or 2026-11-18 19:00", TextInputStyle.Short, true, existing ? new Date(Number(existing.endsAt)).toISOString().slice(0,16).replace("T"," ") : undefined));
  return modal;
}
async function showMyCommunityRaffles(interaction: ButtonInteraction, notice?: string) {
  const submissions = await listMyCommunityRaffles(interaction.guild!.id, interaction.user.id);
  const status = (item: {status:string;reviewNote:string|null}) => item.status === "pending" ? "🕒 Awaiting Council approval" : item.status === "changes_requested" ? "📝 Changes requested" + (item.reviewNote ? ": " + item.reviewNote : "") : item.status === "approved" ? "✅ Approved and published" : item.status === "rejected" ? "❌ Rejected" + (item.reviewNote ? ": " + item.reviewNote : "") : "✖ Cancelled";
  const lines = submissions.map(item => "**" + item.name + "** — " + status(item) + "\n🎁 " + item.prize + "\n⏳ Ends <t:" + Math.floor(Number(item.endsAt)/1000) + ":F>");
  const embed = new EmbedBuilder().setColor(0x7B2CBF).setTitle("📋 MY GIVEAWAY SUBMISSIONS").setDescription([notice, lines.length ? lines.join("\n\n") : "You have not submitted a giveaway yet."].filter(Boolean).join("\n\n").slice(0,4000));
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (const item of submissions.slice(0, 4)) if (item.status === "pending" || item.status === "changes_requested") rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("✏️ Edit", REALM_PREFIX + ":community-raffle:edit:" + item.id, ButtonStyle.Secondary), button("✖ Cancel", REALM_PREFIX + ":community-raffle:cancel:" + item.id, ButtonStyle.Danger)));
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("📦 Prize Delivery", REALM_PREFIX+":delivery:hosted", ButtonStyle.Secondary), button("🏆 My Winnings", REALM_PREFIX+":delivery:winnings", ButtonStyle.Secondary)));
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("🎁 Submit Giveaway", REALM_PREFIX + ":community-raffle:create"), button("◀ Raffles", REALM_PREFIX + ":raffles", ButtonStyle.Secondary)));
  await interaction.update({ embeds:[embed], components:rows });
}


async function showHostedDelivery(interaction: ButtonInteraction, notice?: string) {
  const rows: ActionRowBuilder<ButtonBuilder>[]=[]; const raffles=(await raffleStore.all()).filter(r=>r.guildId===interaction.guild!.id && r.hostId===interaction.user.id && !!r.winnerId);
  const lines=raffles.slice(0,8).map(r=>`**${r.name}** — ${r.prize}\nWinner: <@${r.winnerId}> • Status: **${deliveryLabel(r.deliveryStatus)}**${r.hostDeliveryConfirmedAt?"\nHost confirmed: <t:"+Math.floor(r.hostDeliveryConfirmedAt.getTime()/1000)+":f>":""}${r.winnerReceiptConfirmedAt?"\nReceived: <t:"+Math.floor(r.winnerReceiptConfirmedAt.getTime()/1000)+":f>":""}${r.deliveryDisputeNote?"\n⚠️ "+r.deliveryDisputeNote:""}`);
  for(const r of raffles.filter(r=>r.deliveryStatus==="awaiting_host").slice(0,4)) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("📦 Confirm Sent",REALM_PREFIX+":delivery:host:"+r.id,ButtonStyle.Success)));
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("🏆 My Winnings",REALM_PREFIX+":delivery:winnings",ButtonStyle.Secondary),button("◀ My Giveaways",REALM_PREFIX+":community-raffle:mine",ButtonStyle.Secondary)));
  await interaction.update({embeds:[new EmbedBuilder().setTitle("📦 HOSTED PRIZE DELIVERY").setDescription([notice,lines.join("\n\n")||"No player-hosted giveaway winners yet."].filter(Boolean).join("\n\n").slice(0,4000))],components:rows});
}
async function showWonDelivery(interaction: ButtonInteraction, notice?: string) {
  const rows: ActionRowBuilder<ButtonBuilder>[]=[]; const raffles=(await raffleStore.all()).filter(r=>r.guildId===interaction.guild!.id && r.winnerId===interaction.user.id && !!r.hostId);
  const lines=raffles.slice(0,8).map(r=>`**${r.name}** — ${r.prize}\nHost: <@${r.hostId}> • Status: **${deliveryLabel(r.deliveryStatus)}**${r.hostDeliveryConfirmedAt?"\nHost marked sent: <t:"+Math.floor(r.hostDeliveryConfirmedAt.getTime()/1000)+":f>":""}${r.deliveryDisputeNote?"\n⚠️ "+r.deliveryDisputeNote:""}`);
  for(const r of raffles.filter(r=>r.deliveryStatus==="awaiting_winner").slice(0,2)) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("✅ Confirm Received",REALM_PREFIX+":delivery:winner:"+r.id,ButtonStyle.Success),button("⚠️ Report Problem",REALM_PREFIX+":delivery:dispute:"+r.id,ButtonStyle.Danger)));
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("📦 Host Delivery",REALM_PREFIX+":delivery:hosted",ButtonStyle.Secondary),button("◀ Raffles",REALM_PREFIX+":raffles",ButtonStyle.Secondary)));
  await interaction.update({embeds:[new EmbedBuilder().setTitle("🏆 MY GIVEAWAY WINNINGS").setDescription([notice,lines.join("\n\n")||"You have no player-hosted giveaway wins yet."].filter(Boolean).join("\n\n").slice(0,4000))],components:rows});
}
function deliveryLabel(status?: string|null){return status==="awaiting_host"?"Awaiting host delivery":status==="awaiting_winner"?"Awaiting winner confirmation":status==="completed"?"Completed":status==="disputed"?"Council review required":"Not started";}

function buildCommunityEventModal(timezone: string, existing?: Awaited<ReturnType<typeof getCommunityEvent>>) {
  const modal = new ModalBuilder().setCustomId(REALM_PREFIX + ":community:submit" + (existing ? ":" + existing.id : "")).setTitle(existing ? "Edit Community Event" : "Create Community Event");
  const field = (id: string, label: string, placeholder: string, style = TextInputStyle.Short, required = true, value?: string) => {
    const input = new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(placeholder).setStyle(style).setRequired(required).setMaxLength(style === TextInputStyle.Paragraph ? 1000 : 100);
    if (value) input.setValue(value.slice(0, style === TextInputStyle.Paragraph ? 1000 : 100));
    return new ActionRowBuilder<TextInputBuilder>().addComponents(input);
  };
  modal.addComponents(
    field("title", "Event title", "Aberration cave run", TextInputStyle.Short, true, existing?.title),
    field("category_location", "Category | Map / location", "Hunt | Astraeos - west cave", TextInputStyle.Short, true, existing ? existing.category + " | " + existing.mapLocation : undefined),
    field("start", ("Start date/time (" + timezone + ")").slice(0, 45), "Any time format works! e.g. 5pm, 5:30 PM, tomorrow 7pm, in 2 hours", TextInputStyle.Short, true, existing ? DateTime.fromISO(existing.startAtIso).setZone(timezone).toFormat("yyyy-MM-dd h:mm a") : undefined),
    field("description", "Description and rules", "What players should bring / know", TextInputStyle.Paragraph, true, existing?.description),
    field("capacity", "Player limit (0 = unlimited)", "0", TextInputStyle.Short, true, existing ? String(existing.capacity) : undefined)
  );
  return modal;
}

async function submitCommunityEvent(interaction: ModalSubmitInteraction) {
  if (!interaction.guildId) {
    await interaction.reply({ content: "❌ Community events can only be created inside a server.", flags: MessageFlags.Ephemeral });
    return;
  }
  const editId = interaction.customId.startsWith(REALM_PREFIX + ":community:submit:") ? interaction.customId.slice((REALM_PREFIX + ":community:submit:").length) : null;
  const title = interaction.fields.getTextInputValue("title").trim();
  const categoryLocation = interaction.fields.getTextInputValue("category_location").trim();
  const startRaw = interaction.fields.getTextInputValue("start").trim();
  const draftKey = communityDraftKey(interaction.guildId ?? "", interaction.user.id);
  const draft = communityEventDrafts.get(draftKey);
  const timezone = draft?.timezone ?? "";
  const startMillis = timezone ? parseTime(startRaw, timezone) : null;
  const description = interaction.fields.getTextInputValue("description").trim();
  const capacityRaw = interaction.fields.getTextInputValue("capacity").trim();
  const separator = categoryLocation.indexOf("|");
  const category = (separator >= 0 ? categoryLocation.slice(0, separator) : "Community").trim().slice(0, 60) || "Community";
  const mapLocation = (separator >= 0 ? categoryLocation.slice(separator + 1) : categoryLocation).trim().slice(0, 120);
  const startDate = startMillis === null ? new Date(Number.NaN) : new Date(startMillis);
  const capacity = Number.parseInt(capacityRaw, 10);
  if (!title || !mapLocation || !description || !Number.isFinite(startDate.getTime()) || startDate.getTime() <= Date.now() || !Number.isInteger(capacity) || capacity < 0) {
    await interaction.reply({ content: "❌ Check your event details. Choose your timezone first, then enter a future start time in a format you find natural—for example: Nov 1, 2026 at 7 PM; 11/1/26 7:00pm; 2026-11-01 19:00; tomorrow at 7pm; next Friday 5pm; or in 2 hours. Times use your selected timezone. Player limit must be 0 or higher.", flags: MessageFlags.Ephemeral });
    return;
  }
  const input = { title: title.slice(0, 100), category, mapLocation, description: description.slice(0, 1000), startAtIso: startDate.toISOString(), startAtUnix: Math.floor(startDate.getTime() / 1000), timezone, capacity };
  if (editId) {
    const updated = await updateCommunityEventSubmission(editId, interaction.guildId, interaction.user.id, input);
    if (!updated) { await interaction.reply({ content: "❌ You cannot edit that event, or it is no longer editable.", flags: MessageFlags.Ephemeral }); return; }
  } else {
    const created = await createCommunityEvent({ guildId: interaction.guildId, creatorId: interaction.user.id, ...input });
    void notifyCouncilOfPendingApproval(interaction.client, interaction.guildId, {
      kind: "Community event submission",
      title: created.title,
      submittedBy: interaction.user.id,
      details: "Event date: <t:" + created.startAtUnix + ":F> • " + created.timezone + "\nMap / location: " + created.mapLocation
    }).catch(error => console.warn("Council event DM notification failed:", error));
  }
  communityEventDrafts.delete(draftKey);
  await interaction.reply({ content: "🕒 **Submitted to the High Council.** Your event will only appear in the shared Realm Events panel after approval. Check **My Events** for its status.", flags: MessageFlags.Ephemeral });
}

async function markEventGoing(interaction: ButtonInteraction, eventId: string) {
  const event = await getEventById(eventId);
  if (!event || event.guildId !== interaction.guildId) {
    await showEvents(interaction, "❌ That gathering could not be found.");
    return;
  }
  const updated = await updateEventRsvp(eventId, interaction.user.id, "going");
  if (!updated) {
    await showEvents(interaction, "❌ That gathering is no longer active.");
    return;
  }
  await showEvents(interaction, "🜂 You are now marked **Going** for **" + updated.title + "**.");
}


type RuneBoundDraft = { tier: number | null; tek: boolean | null; baseStats?: number[]; mutationStats?: number[]; otherFees?: number; editorStage?: RuneBoundEditorStage; editorPage?: number; selectedStat?: number; creatureName?: string; baseCreatureName?: string; creatureVariant?: string | null };
const runeBoundDrafts = new Map<string, RuneBoundDraft>();
function runeBoundKey(guildId: string, userId: string) { return guildId + ":" + userId; }
function runeBoundDraft(guildId: string, userId: string) {
  const key = runeBoundKey(guildId, userId);
  let draft = runeBoundDrafts.get(key);
  if (!draft) { draft = { tier: null, tek: null }; runeBoundDrafts.set(key, draft); }
  return draft;
}
const RUNEBOUND_CREATURE_TIERS = ["Legendary", "S", "A", "B", "C"] as const;
function runeBoundCreatureDirectoryView(selectedTier?: string, page = 0) {
  const creatures = listRuneBoundCreatures();
  const tierEmojis: Record<(typeof RUNEBOUND_CREATURE_TIERS)[number], string> = {
    Legendary: "💎", S: "🔴", A: "🟠", B: "🔵", C: "⚪"
  };
  const tierCounts = RUNEBOUND_CREATURE_TIERS.map(tier => ({
    tier,
    count: creatures.filter(creature => creature.tier === tier).length
  }));
  const selected = selectedTier && RUNEBOUND_CREATURE_TIERS.includes(selectedTier as typeof RUNEBOUND_CREATURE_TIERS[number])
    ? selectedTier as typeof RUNEBOUND_CREATURE_TIERS[number] : undefined;
  const embed = new EmbedBuilder().setColor(0x7B2CBF)
    .setTitle("🐉 RUNEBOUND • CHOOSE YOUR CREATURE")
    .setDescription(selected
      ? tierEmojis[selected] + " **" + selected + " Tier** selected. Choose your creature from the list below, or search by name if you only remember part of it."
      : "Start by choosing a creature tier. The creature list will then narrow down to that section, so you don't have to scroll through the entire WoA roster.")
    .addFields(tierCounts.map(item => ({
      name: tierEmojis[item.tier] + " " + item.tier + " Tier",
      value: item.count + " approved creatures",
      inline: true
    })));
  const components: ActionRowBuilder<any>[] = [];
  const tierMenu = new StringSelectMenuBuilder()
    .setCustomId(REALM_PREFIX + ":runebound:creatures:tier")
    .setPlaceholder(selected ? "Change creature tier…" : "Choose a creature tier…")
    .addOptions(RUNEBOUND_CREATURE_TIERS.map(tier => ({
      label: tier + " Tier",
      value: tier,
      description: creatures.filter(creature => creature.tier === tier).length + " approved creatures",
      emoji: tierEmojis[tier]
    })));
  components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(tierMenu));
  if (selected) {
    const names = creatures.filter(creature => creature.tier === selected).map(creature => creature.name);
    const pageSize = 25;
    const pageCount = Math.ceil(names.length / pageSize);
    const safePage = Math.max(0, Math.min(page, pageCount - 1));
    const pageNames = names.slice(safePage * pageSize, (safePage + 1) * pageSize);
    const creatureMenu = new StringSelectMenuBuilder()
      .setCustomId(REALM_PREFIX + ":runebound:creatures:pick")
      .setPlaceholder("Select a " + selected + " tier creature…")
      .addOptions(pageNames.map(name => ({ label: name, value: name, description: selected + " Tier creature" })));
    components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(creatureMenu));
    if (pageCount > 1) {
      components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
        button("◀ Previous", REALM_PREFIX + ":runebound:creatures:page:" + selected + ":" + Math.max(0, safePage - 1), ButtonStyle.Secondary).setDisabled(safePage === 0),
        button("Page " + (safePage + 1) + "/" + pageCount, REALM_PREFIX + ":runebound:creatures:page:noop", ButtonStyle.Secondary).setDisabled(true),
        button("Next ▶", REALM_PREFIX + ":runebound:creatures:page:" + selected + ":" + Math.min(pageCount - 1, safePage + 1), ButtonStyle.Secondary).setDisabled(safePage >= pageCount - 1)
      ));
    }
  }
  components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    button("🔎 Search by Name", REALM_PREFIX + ":runebound:search", ButtonStyle.Primary),
    button("◀ RuneBound Merchant", REALM_PREFIX + ":runebound", ButtonStyle.Secondary)
  ));
  embed.setFooter({ text: "The Wizards of Ark • RuneBound Merchant • Search accepts aliases and creature variants too" });
  return { embeds: [embed], components };
}
function runeBoundCreatureModal() {
  const modal = new ModalBuilder()
    .setCustomId(REALM_PREFIX + ":runebound:creature")
    .setTitle("RuneBound • Find Creature");
  const input = new TextInputBuilder()
    .setCustomId("creature")
    .setLabel("Creature name")
    .setPlaceholder("Rex, Tek Rex, S-Rex, Shiny Rex...")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(80);
  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  return modal;
}
function runeBoundSetupView(guildId: string, userId: string) {
  const draft = runeBoundDraft(guildId, userId);
  const variantButtons = [
    button((draft.tek === false ? "✓ " : "") + "Standard", REALM_PREFIX + ":runebound:variant:standard", draft.tek === false ? ButtonStyle.Success : ButtonStyle.Secondary),
    button((draft.tek === true ? "✓ " : "") + "Tek · +4,000", REALM_PREFIX + ":runebound:variant:tek", draft.tek === true ? ButtonStyle.Success : ButtonStyle.Secondary)
  ];
  const continueButton = button("Continue to base stats", REALM_PREFIX + ":runebound:setup");
  continueButton.setDisabled(draft.tier === null || draft.tek === null);
  const variantNote = draft.creatureVariant
    ? "\n🧬 **Variant detected:** " + draft.creatureVariant + " • inherits " + (draft.baseCreatureName || draft.creatureName) + "'s tier."
    : "";
  return {
    embeds: [new EmbedBuilder().setColor(0x7B2CBF).setTitle("🧮 RUNEBOUND MERCHANT • CREATURE SETUP")
      .setDescription("**Creature:** " + (draft.creatureName || "Not selected") +
        "\n**Base creature:** " + (draft.baseCreatureName || "—") +
        "\n**Automatically assigned tier:** **" + (RUNEBOUND_TIERS.find(item => item.value === draft.tier)?.label || "Not found") + "**" +
        variantNote +
        "\n\nThe creature tier is read from the approved WoA master list. Choose Standard or Tek below; Tek keeps its existing surcharge. Each base stat is priced independently.")],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(...variantButtons),
      new ActionRowBuilder<ButtonBuilder>().addComponents(button("🔎 Change Creature", REALM_PREFIX + ":runebound:start", ButtonStyle.Secondary), continueButton, button("◀ RuneBound", REALM_PREFIX + ":runebound", ButtonStyle.Secondary))
    ]
  };
}
const RUNEBOUND_EDITOR_STATS = ["Health", "Stamina", "Oxygen", "Food", "Weight", "Melee"] as const;
type RuneBoundEditorStage = "base" | "mutation";
function runeBoundEditorModal(stage: RuneBoundEditorStage, index: number) {
  const modal = new ModalBuilder()
    .setCustomId(REALM_PREFIX + ":runebound:editor:set:" + stage + ":" + index)
    .setTitle("RuneBound • Set " + RUNEBOUND_EDITOR_STATS[index]);
  const input = new TextInputBuilder().setCustomId("value").setLabel(RUNEBOUND_EDITOR_STATS[index] + " value (0–999)")
    .setPlaceholder("0").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(3);
  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  return modal;
}
function runeBoundFeesModal(value = 0) {
  const modal = new ModalBuilder().setCustomId(REALM_PREFIX + ":runebound:editor:fees")
    .setTitle("RuneBound • Other Fees");
  const input = new TextInputBuilder().setCustomId("fees").setLabel("Optional Other Fees (points)")
    .setPlaceholder("0").setValue(String(value)).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(9);
  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  return modal;
}
function runeBoundEditorView(guildId: string, userId: string) {
  const draft = runeBoundDraft(guildId, userId);
  const stage: RuneBoundEditorStage = draft.editorStage ?? "base";
  const values = stage === "base" ? (draft.baseStats ??= [0, 0, 0, 0, 0, 0]) : (draft.mutationStats ??= [0, 0, 0, 0, 0, 0]);
  const visible = [0, 1, 2, 3, 4, 5];
  const selectedStat = Math.max(0, Math.min(5, draft.selectedStat ?? 0));
  const totalMutations = (draft.mutationStats ?? [0, 0, 0, 0, 0, 0]).reduce((sum, value) => sum + value, 0);
  const statRows = [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      ...visible.slice(0, 3).map(index => button(
        (selectedStat === index ? "✓ " : "") + RUNEBOUND_EDITOR_STATS[index] + " · " + values[index],
        REALM_PREFIX + ":runebound:editor:select-stat:" + stage + ":" + index,
        selectedStat === index ? ButtonStyle.Success : ButtonStyle.Primary
      ))
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      ...visible.slice(3).map(index => button(
        (selectedStat === index ? "✓ " : "") + RUNEBOUND_EDITOR_STATS[index] + " · " + values[index],
        REALM_PREFIX + ":runebound:editor:select-stat:" + stage + ":" + index,
        selectedStat === index ? ButtonStyle.Success : ButtonStyle.Primary
      ))
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button("−10", REALM_PREFIX + ":runebound:editor:adjust:" + stage + ":" + selectedStat + ":-10", ButtonStyle.Secondary),
      button("−1", REALM_PREFIX + ":runebound:editor:adjust:" + stage + ":" + selectedStat + ":-1", ButtonStyle.Secondary),
      button("+1", REALM_PREFIX + ":runebound:editor:adjust:" + stage + ":" + selectedStat + ":1", ButtonStyle.Secondary),
      button("+10", REALM_PREFIX + ":runebound:editor:adjust:" + stage + ":" + selectedStat + ":10", ButtonStyle.Secondary)
    )
  ];
  const embed = new EmbedBuilder().setColor(0x7B2CBF)
    .setAuthor({ name: "✦ WIZARDS OF ARK  /  RUNEBOUND MERCHANT" })
    .setTitle(stage === "base" ? "🧮 RUNEBOUND • BASE STATS" : "🧬 RUNEBOUND • MUTATION STATS")
    .setDescription(stage === "base"
      ? "All **six base stats** are shown together. Select a stat, then use **−10 / −1 / +1 / +10** to adjust it. Select **Set Exact** for a precise value from **0 to 999**. Exclude mutations, imprint bonuses and manually added levels."
      : "All **six mutation stats** are shown together. Select a stat, then use **−10 / −1 / +1 / +10** to adjust it. Select **Set Exact** for a precise value from **0 to 999**. Mutation total: **" + totalMutations + "** points.")
    .addFields(visible.map(index => ({ name: RUNEBOUND_EDITOR_STATS[index], value: (selectedStat === index ? "▶ " : "▰ ") + "**" + values[index] + "**", inline: true })))
    .addFields({ name: stage === "base" ? "Base stats" : "Mutation total", value: stage === "base" ? "All six shown on one page" : totalMutations + " points", inline: true },
      { name: "Other fees", value: (draft.otherFees ?? 0).toLocaleString("en-US") + " points", inline: true })
    .setFooter({ text: "The Wizards of Ark • RuneBound • Changes are private to your calculation" });
  const actionRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    button("✎ Set Exact", REALM_PREFIX + ":runebound:editor:set:" + stage + ":" + selectedStat, ButtonStyle.Primary),
    button(stage === "base" ? "🧬 Mutation Stats" : "🩶 Base Stats", REALM_PREFIX + ":runebound:editor:stage:" + (stage === "base" ? "mutation" : "base"), ButtonStyle.Secondary),
    button("💠 Other Fees", REALM_PREFIX + ":runebound:editor:fees", ButtonStyle.Secondary),
    button("🧮 Calculate", REALM_PREFIX + ":runebound:editor:calculate", ButtonStyle.Success),
    button("◀ Merchant", REALM_PREFIX + ":runebound", ButtonStyle.Secondary)
  );
  return { embeds: [embed], components: [...statRows, actionRow] };
}
function runeBoundReadNumber(interaction: ModalSubmitInteraction, id: string): number | null {
  const raw = interaction.fields.getTextInputValue(id).trim();
  if (!raw) return 0;
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}
function runeBoundReadDecimal(interaction: ModalSubmitInteraction, id: string): number | null {
  const raw = interaction.fields.getTextInputValue(id).trim();
  if (!raw || !/^[0-9]+(?:[.][0-9]+)?$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}
async function showRuneBoundHome(interaction: ButtonInteraction) {
  await interaction.update({
    embeds: [new EmbedBuilder().setColor(0x7B2CBF).setAuthor({ name: "✦ WIZARDS OF ARK  /  RUNEBOUND MERCHANT" })
      .setTitle("🪄 RUNEBOUND MERCHANT")
      .setDescription("Price creatures or calculate the minimum sale price for the rest of your merchant inventory using the approved WoA schedules.\n\n**Section 1 — Base Stats:** Enter Health, Stamina, Oxygen, Food, Weight and Melee only. Exclude mutations, imprint bonuses and manually added levels. Each stat is priced separately.\n\n**Section 2 — Mutation Stats & Fees:** Enter mutation points for those same six stats. Speed is not included. The calculator adds the six mutation values together; the total must be even. Optional Other Fees remain separate. Ignore the ancestry counter. At 102+ mutation points, the price requires Council approval.\n\n**Other fees:** Add any extra rarity or Shiny fee manually.")
      .setFooter({ text: "The Wizards of Ark • RuneBound Merchant" })],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(button("🧮 Calculate Creature", REALM_PREFIX + ":runebound:start"), button("📖 Pricing Rates", REALM_PREFIX + ":runebound:rates", ButtonStyle.Secondary), button("📚 Full Pricing Guide", REALM_PREFIX + ":runebound:guide")),
      new ActionRowBuilder<ButtonBuilder>().addComponents(button("📋 My Pricing Requests", REALM_PREFIX + ":runebound:requests", ButtonStyle.Secondary), button("🏪 Full Shop Calculator", REALM_PREFIX + ":runebound:shop")),
      new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Realm", REALM_PREFIX + ":home", ButtonStyle.Secondary))
    ]
  });
}
type RuneBoundShopDraft = { itemId: string; qualityPercent?: 25 | 50 | 75 | 100; cursed: boolean; saddleType?: "standard" | "tek" };
const runeBoundShopDrafts = new Map<string, RuneBoundShopDraft>();
function runeBoundShopDraftKey(guildId: string, userId: string) { return guildId + ":" + userId; }
function runeBoundShopNoticeView(title: string, description: string) {
  return {
    embeds: [new EmbedBuilder().setColor(0x7B2CBF).setTitle(title).setDescription(description)
      .setFooter({ text: "The Wizards of Ark • RuneBound Merchant" })],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      button("🏪 Shop Calculator", REALM_PREFIX + ":runebound:shop"),
      button("◀ RuneBound Merchant", REALM_PREFIX + ":runebound", ButtonStyle.Secondary)
    )]
  };
}
function runeBoundShopCategoryView() {
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < RUNEBOUND_SHOP_CATEGORIES.length; i += 4) {
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(...RUNEBOUND_SHOP_CATEGORIES.slice(i, i + 4).map(category =>
      button(category.emoji + " " + category.label, REALM_PREFIX + ":runebound:shop:category:" + category.id)
    )));
  }
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ RuneBound Merchant", REALM_PREFIX + ":runebound", ButtonStyle.Secondary)));
  return { embeds: [new EmbedBuilder().setColor(0x7B2CBF).setTitle("🏪 RUNEBOUND MERCHANT • SHOP CALCULATOR")
    .setDescription("Choose what you are selling. Select an item, enter its quantity, and the calculator will show the minimum price using the approved Council schedule.\n\n**Equipment:** quality adjustments use the approved quality percentages. Cursed surcharges are available where listed.\n**Important:** blueprint sales and protected items remain prohibited.")], components: rows };
}
function runeBoundShopItemView(categoryId: RuneBoundShopCategory) {
  const category = RUNEBOUND_SHOP_CATEGORIES.find(item => item.id === categoryId);
  if (!category) return runeBoundShopCategoryView();
  const available = runeBoundShopItems(categoryId);
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < available.length; i += 5) {
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(...available.slice(i, i + 5).map(item =>
      button(item.name.slice(0, 80), REALM_PREFIX + ":runebound:shop:item:" + item.id)
    )));
  }
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Categories", REALM_PREFIX + ":runebound:shop", ButtonStyle.Secondary), button("◀ Merchant", REALM_PREFIX + ":runebound", ButtonStyle.Secondary)));
  return { embeds: [new EmbedBuilder().setColor(0x7B2CBF).setTitle(category.emoji + " " + category.label.toUpperCase())
    .setDescription(category.description + "\n\n" + available.map(item => "• **" + item.name + "** — " + item.price.toLocaleString("en-GB") + " points" + (item.detail ? " (" + item.detail + ")" : "")).join("\n"))], components: rows };
}
function runeBoundShopOptionsView(guildId: string, userId: string) {
  const draft = runeBoundShopDrafts.get(runeBoundShopDraftKey(guildId, userId));
  const item = draft ? findRuneBoundShopItem(draft.itemId) : undefined;
  if (!draft || !item) return runeBoundShopCategoryView();
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  if (item.category === "saddles") rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    button((draft.saddleType === "standard" ? "✓ " : "") + "Standard Saddle", REALM_PREFIX + ":runebound:shop:saddle:standard", draft.saddleType === "standard" ? ButtonStyle.Success : ButtonStyle.Secondary),
    button((draft.saddleType === "tek" ? "✓ " : "") + "Tek Saddle", REALM_PREFIX + ":runebound:shop:saddle:tek", draft.saddleType === "tek" ? ButtonStyle.Success : ButtonStyle.Secondary)
  ));
  else if (item.quality) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(...([25, 50, 75, 100] as const).map(value =>
    button((draft.qualityPercent === value ? "✓ " : "") + value + "% price", REALM_PREFIX + ":runebound:shop:quality:" + value, draft.qualityPercent === value ? ButtonStyle.Success : ButtonStyle.Secondary)
  )));
  if (item.cursed) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    button((draft.cursed ? "✓ " : "") + "Cursed Variant", REALM_PREFIX + ":runebound:shop:cursed", draft.cursed ? ButtonStyle.Success : ButtonStyle.Secondary),
    button("No Cursed Surcharge", REALM_PREFIX + ":runebound:shop:plain", !draft.cursed ? ButtonStyle.Success : ButtonStyle.Secondary)
  ));
  const proceed = button("Enter Quantity & Calculate", REALM_PREFIX + ":runebound:shop:quantity");
  if (item.category === "saddles" && !draft.saddleType) proceed.setDisabled(true);
  else if (item.quality && item.category !== "saddles" && !draft.qualityPercent) proceed.setDisabled(true);
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(proceed, button("◀ Items", REALM_PREFIX + ":runebound:shop:category:" + item.category, ButtonStyle.Secondary)));
  return { embeds: [new EmbedBuilder().setColor(0x7B2CBF).setTitle("🧮 SHOP ITEM • " + item.name.toUpperCase())
    .setDescription("**Listed minimum:** " + item.price.toLocaleString("en-GB") + " points each" + (item.detail ? "\n" + item.detail : "") +
      (item.category === "saddles" ? "\n\nSelect Standard or Tek. Enter the saddle armour rating and durability; the calculator applies the armour cap and a universal **1,400 durability cap** for both Standard and Tek saddles. Above-cap saddles are rejected." :
       item.quality ? "\n\nChoose the manual quality price band. Numeric stat caps for this equipment category are not included in the current approved pricing schedule, so automatic calculation is not yet possible." : "") +
      (item.cursed ? "\n\nChoose whether the item is a Cursed variant." : ""))], components: rows };
}
function runeBoundShopQuantityModal(saddle = false) {
  const modal = new ModalBuilder().setCustomId(REALM_PREFIX + ":runebound:shop:submit").setTitle("RuneBound • Shop Quantity");
  if (saddle) modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("armour").setLabel("Saddle armour rating").setPlaceholder("e.g. 100").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(8)),
    new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("durability").setLabel("Saddle durability (max 1400)").setPlaceholder("e.g. 1200").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(8))
  );
  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("quantity").setLabel("Quantity").setPlaceholder("1").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(5)),
    new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("materials").setLabel("Total extra material cost (points)").setPlaceholder("0").setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(12))
  );
  return modal;
}
function runeBoundShopResultEmbed(result: ReturnType<typeof calculateRuneBoundShopPrice>) {
  const embed = new EmbedBuilder().setColor(0x4C9A78).setTitle("🧾 RUNEBOUND MERCHANT • SHOP VALUATION")
    .setDescription("**Item:** " + result.item.name + "\n**Quantity:** " + result.quantity.toLocaleString("en-GB") +
      (result.item.quality ? "\n**Quality price band:** " + result.qualityPercent + "%" : "") +
      (result.qualityRatio !== undefined ? "\n**Saddle armour:** " + result.armourValue + " / " + (result.saddleType === "tek" ? "223.2" : "124") + " (" + result.qualityRatio.toFixed(1) + "%)\n**Durability:** " + result.durabilityValue + " / 1,400" : "") +
      (result.cursedUnit ? "\n**Variant:** Cursed" : ""));
  embed.addFields(
    { name: "Approved base minimum", value: result.unitBase.toLocaleString("en-GB") + " points each", inline: true },
    ...(result.cursedUnit ? [{ name: "Cursed surcharge", value: result.cursedUnit.toLocaleString("en-GB") + " points each", inline: true }] : []),
    { name: "Item subtotal", value: result.subtotal.toLocaleString("en-GB") + " points", inline: true },
    ...(result.materialCost ? [{ name: "Additional material cost", value: result.materialCost.toLocaleString("en-GB") + " points", inline: true }] : []),
    { name: "Minimum sale price", value: "**" + result.total.toLocaleString("en-GB") + " points**", inline: false }
  );
  embed.setFooter({ text: "Wizards of Ark • Runebound Merchant Council • Minimum prices only" });
  return embed;
}

function runeBoundRatesView() {
  const base = ["0–49: Free", "50–54: +813", "55–59: +1,625", "60–64: +3,250", "65–69: +4,875", "70–74: +6,500", "75–79: +8,125", "80+: +9,750"];
  const mutations = ["0: Free", "2–10: +650", "12–20: +1,625", "22–40: +3,250", "42–60: +6,500", "62–80: +9,750", "82–100: +13,000", "102+: Council approval required"];
  return {
    embeds: [new EmbedBuilder().setColor(0x7B2CBF).setTitle("📖 RUNEBOUND MERCHANT • PRICING CODEX")
      .setDescription("**Creature tier**\nC: 2,000 • B: 4,000 • A: 10,000 • S: 15,000 • Legendary: 20,000\n\n**Variant**\nTek: +4,000\n\n**Per base stat (each stat priced separately)**\n" + base.map(line => "• " + line).join("\n") + "\n\n**Mutation points**\n" + mutations.map(line => "• " + line).join("\n") + "\n\nOther rarity / Shiny fees are entered manually. Rates include the 35% reduction stated in the WoA calculator.")
      .setFooter({ text: "The Wizards of Ark • RuneBound Merchant" })],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("🧮 Calculate Creature", REALM_PREFIX + ":runebound:start"), button("📚 Full Pricing Guide", REALM_PREFIX + ":runebound:guide"), button("◀ RuneBound", REALM_PREFIX + ":runebound", ButtonStyle.Secondary))]
  };
}
function runeBoundResultEmbed(result: ReturnType<typeof calculateRuneBoundPrice>) {
  const embed = new EmbedBuilder().setColor(result.requiresCouncil ? 0xD69E36 : 0x4C9A78)
    .setTitle("🧾 RUNEBOUND MERCHANT • VALUATION")
    .setDescription("**Tier:** " + result.tierLabel + " • **Variant:** " + (result.tek ? "Tek" : "Standard") + "\nEach base stat is priced independently. Values exclude mutations, imprint bonuses and manually added levels.");
  const fields = result.fees.filter(fee => fee.amount !== 0).map(fee => ({
    name: fee.label,
    value: fee.amount === null ? "Council approval required" : "+" + fee.amount.toLocaleString("en-GB") + " points",
    inline: true
  }));
  embed.addFields(...fields);
  if (result.requiresCouncil) {
    embed.addFields({ name: "Minimum price", value: "**Price pending**\nYour request is automatically sent to the High Council when you calculate at 102+ mutation points.", inline: false });
  } else {
    embed.addFields({ name: "Minimum price", value: "**" + result.total!.toLocaleString("en-GB") + " points**", inline: false });
  }
  embed.setFooter({ text: "The Wizards of Ark • RuneBound Merchant" });
  return embed;
}

async function showMyRuneBoundRequests(interaction: ButtonInteraction, notice?: string) {
  const requests = await listMyRuneBoundApprovals(interaction.guildId ?? "", interaction.user.id);
  const lines = requests.map(request => {
    const status = request.status === "pending" ? "🕒 Pending Council review" : request.status === "approved" ? "✅ Approved • **" + (request.approvedPrice ?? 0).toLocaleString("en-GB") + " points**" : "❌ Rejected" + (request.reviewNote ? " — " + request.reviewNote : "");
    return "**" + request.creatureName + "** • " + request.mutationPoints + " mutation points\n" + status + (request.reviewedBy ? "\nReviewed by <@" + request.reviewedBy + ">" : "") + "\nSubmitted <t:" + Math.floor(request.createdAt.getTime() / 1000) + ":R>";
  });
  const embed = new EmbedBuilder().setColor(0x7B2CBF).setTitle("📋 MY RUNEBOUND PRICING REQUESTS").setDescription([notice, lines.length ? lines.join("\n\n") : "You have not submitted any 102+ mutation pricing requests yet."].filter(Boolean).join("\n\n").slice(0, 4000));
  await interaction.update({ embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("🔄 Refresh", REALM_PREFIX + ":runebound:requests", ButtonStyle.Secondary), button("◀ RuneBound Merchant", REALM_PREFIX + ":runebound", ButtonStyle.Secondary))] });
}
async function showHome(interaction: ButtonInteraction) {
  // Always return to the same illustrated Realm Portal used by /realm.
  // This keeps the portal artwork, copy, and chamber names consistent
  // instead of rebuilding the older text-only home panel.
  await interaction.update(await buildRealmPanel(interaction.guildId ?? undefined, interaction.user.id));
}

async function showUnknown(interaction: ButtonInteraction, section: string) { await interaction.update({ content: `❌ Unknown Realm section: ${section}`, embeds: [], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Home", `${REALM_PREFIX}:home`, ButtonStyle.Secondary))] }); }

function button(label: string, customId: string, style: ButtonStyle = ButtonStyle.Primary) { return new ButtonBuilder().setLabel(label).setCustomId(customId).setStyle(style); }

function realmCodexHome() {
  return {
    embeds: [new EmbedBuilder()
      .setColor(0x542080)
      .setAuthor({ name: "✦ WIZARDS OF ARK  /  MEMBER HOW-TO GUIDE" })
      .setTitle("📖 THE REALM • HOW-TO GUIDE")
      .setDescription("*New to the Realm, or looking for a refresher? Start here.*\n\nChoose a guide to learn where to go, what to do, and how each community feature works. Each page walks you through the basics step by step.")
      .setFooter({ text: "WOA MEMBER GUIDE  ✦  YOUR FIRST STEPS START HERE" })],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        button("🔮 Arcane Realm Guide", `${REALM_PREFIX}:codex:arcane`),
        button("🎟️ Entering Raffles", `${REALM_PREFIX}:codex:raffles`),
        button("📜 Completing Bounties", `${REALM_PREFIX}:codex:bounties`)
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        button("🏆 Joining Events", `${REALM_PREFIX}:codex:events`),
        button("◀ Realm Portal", `${REALM_PREFIX}:home`, ButtonStyle.Secondary)
      )
    ]
  };
}

function realmCodexSection(section: string) {
  const data: Record<string,{title:string;description:string}> = {
    arcane: {
      title: "🔮 HOW TO • ARCANE REALM",
      description: "**Your first steps**\n1. Open **Arcane Realm** from the Realm Portal.\n2. Create your Wizard and choose your path when prompted.\n3. Open **Wizard** whenever you want to check your class, level, XP, Sigils, equipment or special move.\n\n**Prepare your Wizard**\n• Visit the **Armory** to equip armor, a focus, spells, relics and cosmetics.\n• Visit the **Grand Sigil Exchange** to browse items you can purchase with Sigils.\n\n**Take part**\n• Enter **Trials** to battle Arcane creatures or challenge another player who has created a Wizard.\n• Visit **Rankings** to see the highest-level Wizards.\n\n**Important:** Arcane Realm progression is separate from your normal ARK and WoA community progression."
    },
    raffles: {
      title: "🎟️ HOW TO • ENTER A RAFFLE",
      description: "**How to enter**\n1. Open the **Ritual Chamber** from the Realm Portal.\n2. Browse the active raffles and open the one you are interested in.\n3. Read the prize, closing time and entry details before entering.\n4. Use the entry option shown for that raffle and confirm your entry.\n\n**Using Sigils**\nSome raffles allow Sigils to be exchanged for additional entries. This option only appears when enabled for that raffle.\n\n**After entering**\nKeep an eye on the raffle announcement. The High Council announces the winner when the raffle closes. Each raffle may have its own entry rules, so always read its details."
    },
    bounties: {
      title: "📜 HOW TO • COMPLETE A BOUNTY",
      description: "**Before you hunt**\n1. Open the **Hunt Board** from the Realm Portal.\n2. Read the active bounty from beginning to end.\n3. Check the required creature, target stat, level range and any special conditions.\n\n**Complete the challenge**\n4. Hunt for a creature that meets every listed requirement.\n5. Gather the proof requested in the bounty instructions. This may include screenshots or specific taming and cryopod details.\n6. Follow the exact turn-in method stated in the bounty announcement.\n\n**Important:** Requirements can change between hunts. The active bounty announcement is the final word—do not rely on an older bounty or skip the proof and turn-in instructions."
    },
    events: {
      title: "🏆 HOW TO • JOIN A WO A EVENT".replace("WO A", "WOA"),
      description: "**Find an event**\n1. Open the **Event Hall** from the Realm Portal.\n2. Browse upcoming gatherings and open an event to read its details.\n3. Check the date, time, description, location and any participation requirements.\n\n**Save your place**\n4. Press **Going** on the event to RSVP.\n5. Return to the Event Hall if you need to review the details or update your response.\n\n**On event day**\nFollow the host's instructions in the event announcement and arrive prepared. RSVPing helps the host and Council plan for attendance, but always read the event post for any special rules."
    }
  };
  const item=data[section];
  if(!item) return realmCodexHome();
  return {
    embeds: [new EmbedBuilder().setColor(0x542080).setTitle(item.title).setDescription(item.description)],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      button("◀ All How-To Guides", `${REALM_PREFIX}:codex`),
      button("◀ Realm Portal", `${REALM_PREFIX}:home`, ButtonStyle.Secondary)
    )]
  };
}

export async function buildRealmPanel(guildId?: string, userId?: string) {
  const progressSummary = guildId && userId ? await buildCommunityProgressHomeSummary(guildId, userId) : null;
  const activeBounties = guildId ? await bountyStore.getActive(guildId) : [];
  const bountySummary = activeBounties.length
    ? activeBounties.slice(0, 3).map((bounty, index) => "**" + (index + 1) + ". " + bounty.dinos.join(", ") + "**\n⌁ " + bounty.stats.join(", ") + " • Target range 40–50").join("\n\n")
    : "*The hunt board is quiet. Watch for the next Council inscription.*";
  const portal = new EmbedBuilder()
    .setColor(0x35105C)
    .setAuthor({ name: "✦ WIZARDS, WARLOCKS & WITCHES  /  THE REALM PORTAL" })
    .setTitle("🌌 THE WIZARDS OF ARK")
    .setDescription("*Beyond the veil lies a realm of fellowship, discovery and arcane wonder.*\n\nWelcome to the **Realm Portal** — your gateway to the community's gatherings, challenges, knowledge and the Arcane Realm. Choose a chamber below and begin your journey.")
    .setImage("https://raw.githubusercontent.com/emilio1229/woa-event-bot/main/assets/Arcane%20Realm%20Panel.png")
    .addFields(
      ...(progressSummary ? [{ name: "✦ YOUR WOA COMMUNITY PROGRESS", value: progressSummary, inline: false }] : []),
      { name: "✧ THE ARCANE REALM", value: "Create your Wizard, master spells, gather relics and test your strength in the Trials.", inline: false },
      { name: "🎟️ THE RITUAL CHAMBER", value: "Discover active community giveaways and claim your chance at the offering.", inline: true },
      { name: "📜 THE HUNT BOARD", value: bountySummary, inline: true },
      { name: "🏆 THE EVENT HALL", value: "Find upcoming gatherings, meet fellow survivors and mark your attendance.", inline: true },
      { name: "📖 THE HOW-TO GUIDE", value: "Step-by-step help for using the Realm, joining activities and getting started.", inline: true },
      { name: "🪄 RUNEBUND MERCHANT", value: "Price crafted goods with the Realm's merchant tools.", inline: true }
    ).setFooter({ text: "WIZARDS, WARLOCKS & WITCHES  ✦  CHOOSE YOUR CHAMBER" });
  return { embeds: [portal], components: [
    new ActionRowBuilder<ButtonBuilder>().addComponents(button("🌌 Arcane Realm", "woa:arcane:open"), button("🎟️ Ritual Chamber", `${REALM_PREFIX}:raffles`), button("📜 Hunt Board", `${REALM_PREFIX}:bounties`)),
    new ActionRowBuilder<ButtonBuilder>().addComponents(button("🏆 Event Hall", `${REALM_PREFIX}:events`), button("📖 How-To Guide", `${REALM_PREFIX}:codex`), button("🪄 RuneBound Merchant", `${REALM_PREFIX}:runebound`)),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button("👤 My WoA Profile", `${REALM_PREFIX}:community:profile`)
    )
  ] };
}

export async function handleRealmPanel(interaction: Interaction): Promise<boolean> {
  if (await handleCommunityProgressInteraction(interaction)) return true;

  if (interaction.isModalSubmit() && interaction.customId === REALM_PREFIX + ":runebound:shop:submit") {
    // Shop modals are launched from the calculator message. Narrow to the message-backed
    // modal subtype before updating that same message (base ModalSubmitInteraction has no update()).
    if (!interaction.isFromMessage()) {
      await interaction.reply({ content: "❌ This shop form is no longer attached to the calculator. Please start again.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (!interaction.guildId) { await interaction.update(runeBoundShopNoticeView("❌ SHOP CALCULATOR", "Use the shop calculator inside the WoA server.")); return true; }
    const key = runeBoundShopDraftKey(interaction.guildId, interaction.user.id);
    const draft = runeBoundShopDrafts.get(key);
    const item = draft ? findRuneBoundShopItem(draft.itemId) : undefined;
    if (!draft || !item) { await interaction.update(runeBoundShopNoticeView("❌ CALCULATION EXPIRED", "Your shop calculation expired. Start again from RuneBound Merchant.")); return true; }
    const quantity = runeBoundReadNumber(interaction, "quantity");
    const materialCost = runeBoundReadNumber(interaction, "materials");
    const armourValue = item.category === "saddles" ? runeBoundReadDecimal(interaction, "armour") : undefined;
    const durabilityValue = item.category === "saddles" ? runeBoundReadNumber(interaction, "durability") : undefined;
    if (quantity === null || materialCost === null || quantity < 1 || (item.category === "saddles" && (armourValue === null || durabilityValue === null))) { await interaction.update(runeBoundShopNoticeView("❌ CHECK YOUR ENTRIES", "Enter a whole quantity of at least 1 and a non-negative material cost.")); return true; }
    try {
      const result = calculateRuneBoundShopPrice({ item, quantity, qualityPercent: draft.qualityPercent, cursed: draft.cursed, materialCost, saddleType: draft.saddleType, armourValue: armourValue ?? undefined, durabilityValue: durabilityValue ?? undefined });
      runeBoundShopDrafts.delete(key);
      await interaction.update({ embeds: [runeBoundShopResultEmbed(result)],
        components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("🏪 Price Another Item", REALM_PREFIX + ":runebound:shop"), button("◀ RuneBound Merchant", REALM_PREFIX + ":runebound", ButtonStyle.Secondary))] });
    } catch (error) {
      await interaction.update(runeBoundShopNoticeView("❌ UNABLE TO VALUE ITEM", error instanceof Error ? error.message : "Unable to calculate this item."));
    }
    return true;
  }
  if (interaction.isModalSubmit() && interaction.customId === REALM_PREFIX + ":runebound:creature") {
    if (!interaction.guildId) {
      await interaction.reply({ embeds: [new EmbedBuilder().setColor(0xB34A4A).setTitle("❌ RUNEBOUND • SERVER REQUIRED").setDescription("Use RuneBound Merchant inside the WoA server.")], flags: MessageFlags.Ephemeral });
      return true;
    }
    const key = runeBoundKey(interaction.guildId, interaction.user.id);
    const enteredName = interaction.fields.getTextInputValue("creature").trim();
    const match = getRuneBoundCreatureTier(enteredName);
    if (!match) {
      const response = {
        embeds: [new EmbedBuilder().setColor(0xB34A4A).setTitle("❌ CREATURE NOT FOUND").setDescription("That name is not in the approved WoA tier list. Check the spelling or try the base creature name. No tier has been guessed.")],
        components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("🔎 Try Another Creature", REALM_PREFIX + ":runebound:start", ButtonStyle.Primary), button("◀ RuneBound Merchant", REALM_PREFIX + ":runebound", ButtonStyle.Secondary))]
      };
      if (interaction.isFromMessage() && interaction.message.flags.has(MessageFlags.Ephemeral)) await interaction.update(response);
      else await interaction.reply({ ...response, flags: MessageFlags.Ephemeral });
      return true;
    }
    runeBoundDrafts.set(key, {
      tier: match.tierValue,
      tek: match.tek,
      creatureName: match.inputName,
      baseCreatureName: match.creatureName,
      creatureVariant: match.variant
    });
    const setup = runeBoundSetupView(interaction.guildId, interaction.user.id);
    if (interaction.isFromMessage() && interaction.message.flags.has(MessageFlags.Ephemeral)) await interaction.update(setup);
    else await interaction.reply({ ...setup, flags: MessageFlags.Ephemeral });
    return true;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith(REALM_PREFIX + ":runebound:editor:set:")) {
    if (!interaction.isFromMessage()) {
      await interaction.reply({ content: "❌ This RuneBound editor is no longer attached to its calculator. Start a new calculation.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (!interaction.guildId) {
      await interaction.reply({ content: "❌ Use RuneBound Merchant inside the WoA server.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const parts = interaction.customId.slice((REALM_PREFIX + ":runebound:editor:set:").length).split(":");
    const stage = parts[0] as RuneBoundEditorStage;
    const index = Number(parts[1]);
    const value = runeBoundReadNumber(interaction, "value");
    if ((stage !== "base" && stage !== "mutation") || !Number.isInteger(index) || index < 0 || index > 5 || value === null || value > 999) {
      await interaction.update({ embeds: [new EmbedBuilder().setColor(0xB34A4A).setTitle("❌ INVALID STAT VALUE").setDescription("Enter a whole number from 0 to 999. Your other values have been kept.")], components: runeBoundEditorView(interaction.guildId, interaction.user.id).components });
      return true;
    }
    const draft = runeBoundDraft(interaction.guildId, interaction.user.id);
    const values = stage === "base" ? (draft.baseStats ??= [0,0,0,0,0,0]) : (draft.mutationStats ??= [0,0,0,0,0,0]);
    values[index] = value;
    draft.editorStage = stage;
    draft.editorPage = stage === "base" || index < 3 ? 0 : 1;
    await interaction.update(runeBoundEditorView(interaction.guildId, interaction.user.id));
    return true;
  }
  if (interaction.isModalSubmit() && interaction.customId === REALM_PREFIX + ":runebound:editor:fees") {
    if (!interaction.isFromMessage() || !interaction.guildId) {
      await interaction.reply({ content: "❌ This RuneBound editor has expired. Start a new calculation.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const fees = runeBoundReadNumber(interaction, "fees");
    if (fees === null) {
      await interaction.update({ embeds: [new EmbedBuilder().setColor(0xB34A4A).setTitle("❌ INVALID OTHER FEES").setDescription("Enter a non-negative whole number. Your stat values have been kept.")], components: runeBoundEditorView(interaction.guildId, interaction.user.id).components });
      return true;
    }
    runeBoundDraft(interaction.guildId, interaction.user.id).otherFees = fees;
    await interaction.update(runeBoundEditorView(interaction.guildId, interaction.user.id));
    return true;
  }
  if (interaction.isModalSubmit() && interaction.customId === REALM_PREFIX + ":community:timezone:custom") {
    if (!interaction.guildId) { await interaction.reply({ content: "❌ Choose an event timezone inside a server.", flags: MessageFlags.Ephemeral }); return true; }
    const key = communityDraftKey(interaction.guildId, interaction.user.id);
    const draft = communityEventDrafts.get(key);
    const timezone = interaction.fields.getTextInputValue("timezone").trim();
    if (!draft || !IANAZone.isValidZone(timezone)) {
      await interaction.reply({ content: "❌ That timezone is invalid or the setup expired. Use an IANA timezone such as America/Phoenix, Europe/London, or Asia/Tokyo, then start again.", flags: MessageFlags.Ephemeral });
      return true;
    }
    draft.timezone = timezone;
    await interaction.reply({ content: "🌎 Timezone selected: **" + timezone + "**. Continue to enter the event details.", flags: MessageFlags.Ephemeral, components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("Continue to event details", REALM_PREFIX + ":community:continue"))] });
    return true;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith(REALM_PREFIX + ":delivery:dispute-submit:")) {
    const id=interaction.customId.slice((REALM_PREFIX+":delivery:dispute-submit:").length); const reason=interaction.fields.getTextInputValue("reason").trim();
    const ok=reason.length>0 && await disputeDelivery(id, interaction.guildId??"", interaction.user.id, reason);
    await interaction.reply({content:ok?"⚠️ Your delivery concern has been sent to the Council for review.":"❌ That delivery could not be disputed.",flags:MessageFlags.Ephemeral}); return true;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith(REALM_PREFIX + ":community-raffle:submit")) {
    if (!interaction.guildId) { await interaction.reply({ content: "❌ Submit giveaways inside the WoA server.", flags: MessageFlags.Ephemeral }); return true; }
    const editId = interaction.customId.startsWith(REALM_PREFIX + ":community-raffle:submit:") ? interaction.customId.slice((REALM_PREFIX + ":community-raffle:submit:").length) : null;
    const name = interaction.fields.getTextInputValue("name").trim(); const prize = interaction.fields.getTextInputValue("prize").trim(); const raw = interaction.fields.getTextInputValue("ends").trim();
    const endsAt = parseTime(raw, "UTC");
    if (!name || !prize || name.length > 100 || prize.length > 1000 || endsAt === null || !Number.isFinite(endsAt) || endsAt <= Date.now()) { await interaction.reply({ content: "❌ Check the giveaway name, prize and future end time. Times are interpreted as UTC; relative times such as ‘in 2 hours’ also work.", flags: MessageFlags.Ephemeral }); return true; }
    const input = { name, prize, endsAt };
    let submission;
    if (editId) {
      submission = await updateCommunityRaffle(editId, interaction.guildId, interaction.user.id, input);
      if (!submission) { await interaction.reply({ content: "❌ That submission is no longer editable.", flags: MessageFlags.Ephemeral }); return true; }
    } else {
      submission = await createCommunityRaffle({ guildId: interaction.guildId, creatorId: interaction.user.id, ...input });
    }
    void notifyCouncilOfPendingApproval(interaction.client, interaction.guildId, {
      kind: "Player giveaway submission",
      title: submission.name,
      submittedBy: interaction.user.id,
      details: "Prize: " + submission.prize + "\nEnds: <t:" + Math.floor(Number(submission.endsAt) / 1000) + ":F>"
    }).catch(error => console.warn("Council giveaway DM notification failed:", error));
    await interaction.reply({ content: "🕒 **Your giveaway has been submitted to the High Council.** It will only be published after approval. Hosts cannot enter their own giveaway.", flags: MessageFlags.Ephemeral }); return true;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith(REALM_PREFIX + ":community:submit")) { await submitCommunityEvent(interaction); return true; }
  if (!interaction.isButton() && !interaction.isStringSelectMenu()) return false;
  const customId = interaction.customId;
  if (!customId.startsWith(REALM_PREFIX)) return false;
  const section = customId.slice(`${REALM_PREFIX}:`.length);
  if (section.startsWith("runebound:editor:")) {
    if (!interaction.isButton() || !interaction.guildId) return true;
    const draft = runeBoundDraft(interaction.guildId, interaction.user.id);
    if (section.startsWith("runebound:editor:select-stat:")) {
      const parts = section.split(":");
      const stage = parts[3] as RuneBoundEditorStage;
      const index = Number(parts[4]);
      if ((stage !== "base" && stage !== "mutation") || !Number.isInteger(index) || index < 0 || index > 5) {
        await interaction.reply({ content: "❌ That stat selection is invalid.", flags: MessageFlags.Ephemeral }); return true;
      }
      draft.selectedStat = index;
      draft.editorStage = stage;
      await interaction.update(runeBoundEditorView(interaction.guildId, interaction.user.id)); return true;
    }
    if (section.startsWith("runebound:editor:adjust:")) {
      const parts = section.split(":");
      const stage = parts[3] as RuneBoundEditorStage;
      const index = Number(parts[4]);
      const delta = Number(parts[5]);
      if ((stage !== "base" && stage !== "mutation") || !Number.isInteger(index) || index < 0 || index > 5 || ![-10,-1,1,10].includes(delta)) {
        await interaction.reply({ content: "❌ That stat adjustment is invalid.", flags: MessageFlags.Ephemeral }); return true;
      }
      const values = stage === "base" ? (draft.baseStats ??= [0,0,0,0,0,0]) : (draft.mutationStats ??= [0,0,0,0,0,0]);
      values[index] = Math.max(0, Math.min(999, values[index] + delta));
      draft.editorStage = stage; draft.editorPage = 0; draft.selectedStat = index;
      await interaction.update(runeBoundEditorView(interaction.guildId, interaction.user.id)); return true;
    }
    if (section.startsWith("runebound:editor:set:")) {
      const parts = section.split(":");
      const stage = parts[3] as RuneBoundEditorStage;
      const index = Number(parts[4]);
      if ((stage !== "base" && stage !== "mutation") || !Number.isInteger(index) || index < 0 || index > 5) {
        await interaction.reply({ content: "❌ That stat selector is invalid.", flags: MessageFlags.Ephemeral }); return true;
      }
      await interaction.showModal(runeBoundEditorModal(stage, index)); return true;
    }
    if (section.startsWith("runebound:editor:page:")) {
      const page = Number(section.slice("runebound:editor:page:".length));
      draft.editorPage = Math.max(0, Math.min(1, Number.isInteger(page) ? page : 0));
      await interaction.update(runeBoundEditorView(interaction.guildId, interaction.user.id)); return true;
    }
    if (section.startsWith("runebound:editor:stage:")) {
      const stage = section.slice("runebound:editor:stage:".length);
      if (stage !== "base" && stage !== "mutation") { await interaction.reply({ content: "❌ That calculator section is invalid.", flags: MessageFlags.Ephemeral }); return true; }
      draft.editorStage = stage; draft.editorPage = 0;
      draft.selectedStat ??= 0;
      await interaction.update(runeBoundEditorView(interaction.guildId, interaction.user.id)); return true;
    }
    if (section === "runebound:editor:fees") { await interaction.showModal(runeBoundFeesModal(draft.otherFees ?? 0)); return true; }
    if (section === "runebound:editor:calculate") {
      const baseStats = draft.baseStats ?? [0,0,0,0,0,0];
      const mutationStats = draft.mutationStats ?? [0,0,0,0,0,0];
      const mutationPoints = mutationStats.reduce((sum, value) => sum + value, 0);
      if (mutationPoints % 2 !== 0) {
        await interaction.reply({ content: "❌ Mutation points must total an even number. Adjust the mutation values and try again.", flags: MessageFlags.Ephemeral }); return true;
      }
      try {
        const result = calculateRuneBoundPrice({ tier: draft.tier ?? 0, tek: draft.tek ?? false, stats: baseStats, mutationPoints, otherFees: draft.otherFees ?? 0 });
        if (result.requiresCouncil) {
          const baseSubtotal = result.fees.reduce((sum, fee) => sum + (fee.amount ?? 0), 0);
          const approval = await createRuneBoundApprovalRequest({ guildId: interaction.guildId, creatorId: interaction.user.id,
            creatureName: draft.creatureName ?? draft.baseCreatureName ?? "Unknown creature", tierLabel: result.tierLabel, tek: result.tek,
            baseStats, mutationStats, mutationPoints, otherFees: draft.otherFees ?? 0, baseSubtotal });
          if (approval.created) {
            void notifyCouncilOfPendingApproval(interaction.client, interaction.guildId, {
              kind: "RuneBound mutation price approval",
              title: approval.request.creatureName + " • " + approval.request.mutationPoints + " mutation points",
              submittedBy: interaction.user.id,
              details: "Tier: " + approval.request.tierLabel + " • Variant: " + (approval.request.tek ? "Tek" : "Standard") +
                "\nKnown subtotal: " + approval.request.baseSubtotal.toLocaleString("en-GB") + " points"
            }).catch(error => console.warn("Council RuneBound DM notification failed:", error));
          }
        }
        runeBoundDrafts.delete(runeBoundKey(interaction.guildId, interaction.user.id));
        const resultEmbed = runeBoundResultEmbed(result);
        if (result.requiresCouncil) resultEmbed.addFields({ name: "Council review", value: "🕒 Your pricing request has been submitted automatically. Track its decision under **My Pricing Requests**.", inline: false });
        await interaction.update({ embeds: [resultEmbed], components: [
          new ActionRowBuilder<ButtonBuilder>().addComponents(button("🧮 Calculate Another", REALM_PREFIX + ":runebound:again"), button("📖 Pricing Rates", REALM_PREFIX + ":runebound:rates", ButtonStyle.Secondary)),
          new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ RuneBound Merchant", REALM_PREFIX + ":runebound", ButtonStyle.Secondary))
        ] });
      } catch (error) {
        await interaction.reply({ content: "❌ " + (error instanceof Error ? error.message : "Unable to calculate this creature."), flags: MessageFlags.Ephemeral });
      }
      return true;
    }
  }
  if (section === "runebound:requests") { await showMyRuneBoundRequests(interaction as ButtonInteraction); return true; }
  if (section === "runebound:guide") { await interaction.update(runeBoundGuideHome()); return true; }
  if (section.startsWith("runebound:guide:category:")) {
    await interaction.update(runeBoundGuideCategory(section.slice("runebound:guide:category:".length))); return true;
  }
  if (section.startsWith("runebound:guide:section:")) {
    await interaction.update(runeBoundGuideSection(section.slice("runebound:guide:section:".length))); return true;
  }
  if (section === "runebound:guide:select" && interaction.isStringSelectMenu()) {
    await interaction.update(runeBoundGuideSection(interaction.values[0])); return true;
  }
  if (section === "runebound:shop") { await interaction.update(runeBoundShopCategoryView()); return true; }
  if (section.startsWith("runebound:shop:category:")) {
    const category = section.slice("runebound:shop:category:".length) as RuneBoundShopCategory;
    await interaction.update(runeBoundShopItemView(category)); return true;
  }
  if (section.startsWith("runebound:shop:item:")) {
    const itemId = section.slice("runebound:shop:item:".length);
    const item = findRuneBoundShopItem(itemId);
    if (!item) { await interaction.update(runeBoundShopNoticeView("❌ ITEM NOT FOUND", "That shop item is not in the approved pricing list.")); return true; }
    const key = runeBoundShopDraftKey(interaction.guild!.id, interaction.user.id);
    runeBoundShopDrafts.set(key, { itemId, cursed: false, ...(item.quality ? {} : { qualityPercent: 100 as const }) });
    if (!item.quality && !item.cursed) await interaction.showModal(runeBoundShopQuantityModal());
    else await interaction.update(runeBoundShopOptionsView(interaction.guild!.id, interaction.user.id));
    return true;
  }
  if (section.startsWith("runebound:shop:saddle:")) {
    const type = section.slice("runebound:shop:saddle:".length);
    if (type !== "standard" && type !== "tek") { await interaction.update(runeBoundShopNoticeView("❌ INVALID SADDLE TYPE", "Choose Standard or Tek Saddle.")); return true; }
    const draft = runeBoundShopDrafts.get(runeBoundShopDraftKey(interaction.guild!.id, interaction.user.id));
    if (!draft || findRuneBoundShopItem(draft.itemId)?.category !== "saddles") { await interaction.update(runeBoundShopNoticeView("❌ SELECTION EXPIRED", "Your saddle selection expired. Return to the shop calculator and start again.")); return true; }
    draft.saddleType = type;
    await interaction.update(runeBoundShopOptionsView(interaction.guild!.id, interaction.user.id)); return true;
  }
  if (section.startsWith("runebound:shop:quality:")) {
    const value = Number(section.slice("runebound:shop:quality:".length));
    if (![25, 50, 75, 100].includes(value)) { await interaction.update(runeBoundShopNoticeView("❌ INVALID QUALITY", "Choose one of the listed quality price bands.")); return true; }
    const draft = runeBoundShopDrafts.get(runeBoundShopDraftKey(interaction.guild!.id, interaction.user.id));
    if (!draft) { await interaction.update(runeBoundShopNoticeView("❌ SELECTION EXPIRED", "Your shop selection expired. Return to the shop calculator and start again.")); return true; }
    draft.qualityPercent = value as 25 | 50 | 75 | 100;
    await interaction.update(runeBoundShopOptionsView(interaction.guild!.id, interaction.user.id)); return true;
  }
  if (section === "runebound:shop:cursed" || section === "runebound:shop:plain") {
    const draft = runeBoundShopDrafts.get(runeBoundShopDraftKey(interaction.guild!.id, interaction.user.id));
    if (!draft) { await interaction.update(runeBoundShopNoticeView("❌ SELECTION EXPIRED", "Your shop selection expired. Return to the shop calculator and start again.")); return true; }
    draft.cursed = section.endsWith(":cursed");
    await interaction.update(runeBoundShopOptionsView(interaction.guild!.id, interaction.user.id)); return true;
  }
  if (section === "runebound:shop:quantity") {
    const draft = runeBoundShopDrafts.get(runeBoundShopDraftKey(interaction.guild!.id, interaction.user.id));
    const item = draft ? findRuneBoundShopItem(draft.itemId) : undefined;
    if (!draft || !item || (item.category === "saddles" && !draft.saddleType) || (item.quality && item.category !== "saddles" && !draft.qualityPercent)) {
      await interaction.update(runeBoundShopNoticeView("❌ SELECTION REQUIRED", "Choose a valid item and quality band first.")); return true;
    }
    await interaction.showModal(runeBoundShopQuantityModal(item.category === "saddles")); return true;
  }
  if (section === "runebound") { await showRuneBoundHome(interaction as ButtonInteraction); return true; }
  else if (section === "runebound:rates") { await interaction.update(runeBoundRatesView()); return true; }
  else if (section === "runebound:start" || section === "runebound:again") {
    if (!interaction.guildId) { await interaction.reply({ content: "❌ Use RuneBound Merchant inside the WoA server.", flags: MessageFlags.Ephemeral }); return true; }
    runeBoundDrafts.set(runeBoundKey(interaction.guildId, interaction.user.id), { tier: null, tek: null });
    const directory = runeBoundCreatureDirectoryView();
    if (interaction.isButton() && interaction.message.flags.has(MessageFlags.Ephemeral)) await interaction.update(directory);
    else await interaction.reply({ ...directory, flags: MessageFlags.Ephemeral });
    return true;
  }
  else if (section === "runebound:search" && interaction.isButton()) {
    await interaction.showModal(runeBoundCreatureModal()); return true;
  }
  else if (section === "runebound:creatures:tier" && interaction.isStringSelectMenu()) {
    await interaction.update(runeBoundCreatureDirectoryView(interaction.values[0])); return true;
  }
  else if (section.startsWith("runebound:creatures:page:") && interaction.isButton()) {
    const parts = section.split(":");
    if (parts[3] === "noop") return true;
    const tier = parts[3];
    const page = Number(parts[4]);
    if (!RUNEBOUND_CREATURE_TIERS.includes(tier as typeof RUNEBOUND_CREATURE_TIERS[number]) || !Number.isInteger(page) || page < 0) {
      await interaction.update(runeBoundCreatureDirectoryView()); return true;
    }
    await interaction.update(runeBoundCreatureDirectoryView(tier, page)); return true;
  }
  else if (section === "runebound:creatures:pick" && interaction.isStringSelectMenu()) {
    if (!interaction.guildId) {
      await interaction.reply({ content: "❌ Use RuneBound Merchant inside the WoA server.", flags: MessageFlags.Ephemeral }); return true;
    }
    const match = getRuneBoundCreatureTier(interaction.values[0]);
    if (!match) {
      await interaction.update(runeBoundCreatureDirectoryView()); return true;
    }
    runeBoundDrafts.set(runeBoundKey(interaction.guildId, interaction.user.id), {
      tier: match.tierValue, tek: false, creatureName: match.creatureName,
      baseCreatureName: match.creatureName, creatureVariant: null
    });
    await interaction.update(runeBoundSetupView(interaction.guildId, interaction.user.id)); return true;
  }
  else if (section.startsWith("runebound:tier:") && interaction.isButton()) {
    const draft = runeBoundDraft(interaction.guild!.id, interaction.user.id);
    const selectedTier = Number(section.slice("runebound:tier:".length));
    if (!RUNEBOUND_TIERS.some(tier => tier.value === selectedTier)) {
      await interaction.reply({ content: "❌ That creature tier is not valid.", flags: MessageFlags.Ephemeral }); return true;
    }
    draft.tier = selectedTier;
    await interaction.update(runeBoundSetupView(interaction.guild!.id, interaction.user.id)); return true;
  }
  else if (section.startsWith("runebound:variant:") && interaction.isButton()) {
    const draft = runeBoundDraft(interaction.guild!.id, interaction.user.id);
    const selectedVariant = section.slice("runebound:variant:".length);
    if (selectedVariant !== "standard" && selectedVariant !== "tek") {
      await interaction.reply({ content: "❌ That creature variant is not valid.", flags: MessageFlags.Ephemeral }); return true;
    }
    draft.tek = selectedVariant === "tek";
    await interaction.update(runeBoundSetupView(interaction.guild!.id, interaction.user.id)); return true;
  }
  else if (section === "runebound:setup") {
    const draft = runeBoundDrafts.get(runeBoundKey(interaction.guild!.id, interaction.user.id));
    if (!draft || draft.tier === null || draft.tek === null) {
      await interaction.update({ content: "❌ Choose both a creature tier and variant first.", embeds: [], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Setup", REALM_PREFIX + ":runebound:start", ButtonStyle.Secondary))] });
    } else { const draft = runeBoundDraft(interaction.guild!.id, interaction.user.id); draft.baseStats ??= [0,0,0,0,0,0]; draft.mutationStats ??= [0,0,0,0,0,0]; draft.otherFees ??= 0; draft.editorStage = "base"; draft.editorPage = 0; await interaction.update(runeBoundEditorView(interaction.guild!.id, interaction.user.id)); }
    return true;
  }
  if (section === "home") await showHome(interaction as ButtonInteraction);
  else if (section === "community-raffle:create") await interaction.showModal(buildCommunityRaffleModal());
  else if (section === "community-raffle:mine") await showMyCommunityRaffles(interaction as ButtonInteraction);
  else if (section === "delivery:hosted") await showHostedDelivery(interaction as ButtonInteraction);
  else if (section === "delivery:winnings") await showWonDelivery(interaction as ButtonInteraction);
  else if (section.startsWith("delivery:host:")) { const id=section.slice("delivery:host:".length); const ok=await confirmHostDelivery(id, interaction.guild!.id, interaction.user.id); await showHostedDelivery(interaction as ButtonInteraction, ok ? "✅ Delivery marked as sent. The winner can now confirm receipt." : "❌ That delivery cannot be confirmed by this account or is no longer awaiting confirmation."); }
  else if (section.startsWith("delivery:winner:")) { const id=section.slice("delivery:winner:".length); const ok=await confirmWinnerReceipt(id, interaction.guild!.id, interaction.user.id); await showWonDelivery(interaction as ButtonInteraction, ok ? "✅ Receipt confirmed. This giveaway is complete." : "❌ That receipt cannot be confirmed by this account or is no longer awaiting confirmation."); }
  else if (section.startsWith("delivery:dispute:")) { const id=section.slice("delivery:dispute:".length); const modal=new ModalBuilder().setCustomId(REALM_PREFIX+":delivery:dispute-submit:"+id).setTitle("Report a Prize Delivery Problem"); modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("reason").setLabel("What went wrong?").setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000))); await interaction.showModal(modal); }
  else if (section.startsWith("community-raffle:edit:")) { const item = await getCommunityRaffle(section.slice("community-raffle:edit:".length)); if (!item || item.guildId !== interaction.guild!.id || item.creatorId !== interaction.user.id || !["pending","changes_requested"].includes(item.status)) await showMyCommunityRaffles(interaction as ButtonInteraction, "❌ That submission cannot be edited."); else await interaction.showModal(buildCommunityRaffleModal(item)); }
  else if (section.startsWith("community-raffle:cancel:")) { const ok = await cancelCommunityRaffle(section.slice("community-raffle:cancel:".length), interaction.guild!.id, interaction.user.id); await showMyCommunityRaffles(interaction as ButtonInteraction, ok ? "✖ Submission cancelled." : "❌ That submission could not be cancelled."); }
  else if (section === "raffles") await showRaffles(interaction as ButtonInteraction);
  else if (section === "bounties") await showBounties(interaction as ButtonInteraction);
  else if (section === "events") await showEvents(interaction as ButtonInteraction);
  else if (section === "community:create") await interaction.update(communityTimezonePicker());
  else if (section === "community:continue") {
    const key = communityDraftKey(interaction.guild!.id, interaction.user.id);
    const draft = communityEventDrafts.get(key);
    if (!draft?.timezone || !IANAZone.isValidZone(draft.timezone)) {
      await interaction.reply({ content: "❌ Your timezone selection expired. Start creating the event again.", flags: MessageFlags.Ephemeral });
    } else {
      const existing = draft.editId ? await getCommunityEvent(draft.editId) : undefined;
      await interaction.showModal(buildCommunityEventModal(draft.timezone, existing));
    }
  }
  else if (section.startsWith("community:timezone")) {
    if (!interaction.isStringSelectMenu()) return false;
    const editId = section.startsWith("community:timezone:") ? section.slice("community:timezone:".length) || undefined : undefined;
    const timezone = interaction.values[0];
    const key = communityDraftKey(interaction.guild!.id, interaction.user.id);
    if (timezone === "custom") {
      communityEventDrafts.set(key, { timezone: "", editId });
      await interaction.showModal(buildCustomCommunityTimezoneModal());
    } else {
      communityEventDrafts.set(key, { timezone, editId });
      const existing = editId ? await getCommunityEvent(editId) : undefined;
      if (editId && (!existing || existing.creatorId !== interaction.user.id || !["pending", "changes_requested", "approved"].includes(existing.status))) {
        communityEventDrafts.delete(key);
        await interaction.update({ content: "❌ That event cannot be edited.", embeds: [], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Events", REALM_PREFIX + ":events", ButtonStyle.Secondary))] });
      } else await interaction.showModal(buildCommunityEventModal(timezone, existing));
    }
  }
  else if (section === "community:mine") await showMyCommunityEvents(interaction as ButtonInteraction);
  else if (section.startsWith("community:edit:")) {
    const event = await getCommunityEvent(section.slice("community:edit:".length));
    if (!event || event.creatorId !== interaction.user.id || !["pending", "changes_requested", "approved"].includes(event.status)) await showMyCommunityEvents(interaction as ButtonInteraction, "❌ That event cannot be edited.");
    else await interaction.update(communityTimezonePicker(event.id));
  }
  else if (section.startsWith("community:cancel:")) {
    const event = await cancelCommunityEvent(section.slice("community:cancel:".length), interaction.guild!.id, interaction.user.id);
    await showMyCommunityEvents(interaction as ButtonInteraction, event ? "✖ Event cancelled." : "❌ That event could not be cancelled.");
  }
  else if (section.startsWith("community:announcement-rsvp:") || section.startsWith("crp:")) {
    const privateControl = section.startsWith("crp:");
    const parts = section.split(":");
    const eventId = privateControl ? parts[1] : section.slice("community:announcement-rsvp:".length);
    const channelId = privateControl ? parts[2] : interaction.channelId;
    const messageId = privateControl ? parts[3] : interaction.message.id;
    if (!eventId || !channelId || !messageId) {
      const invalid = { content: "❌ That RSVP control is no longer valid.", components: [] };
      if (privateControl) await interaction.update(invalid);
      else await interaction.reply({ ...invalid, flags: MessageFlags.Ephemeral });
      return true;
    }
    if (privateControl) await interaction.deferUpdate();
    else await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const updated = await rsvpCommunityEvent(eventId, interaction.guild!.id, interaction.user.id);
    if (!updated) {
      await interaction.editReply({ content: "❌ This community event is no longer open for RSVP.", components: [] });
      return true;
    }

    const goingUsers = Object.entries(updated.rsvps).filter(([, state]) => state === "going").map(([id]) => id);
    const waitlistUsers = Object.entries(updated.rsvps).filter(([, state]) => state === "waitlist").map(([id]) => id);
    const attendeeList = (ids: string[]) => ids.length ? ids.slice(0, 15).map(id => `<@${id}>`).join(", ") + (ids.length > 15 ? ` +${ids.length - 15} more` : "") : "No one yet";
    const embed = new EmbedBuilder().setColor(0x7B2CBF).setAuthor({ name: "✦ THE WIZARDS OF ARK • COMMUNITY GATHERING" }).setTitle(`🌿 ${updated.title}`)
      .setDescription([`🗺️ **Map / Location:** ${updated.mapLocation}`, `🏷️ **Category:** ${updated.category}`, `🗓️ **Start:** <t:${updated.startAtUnix}:F> • <t:${updated.startAtUnix}:R>`, updated.description].join("\n\n"))
      .addFields(
        { name: "🧙 Hosted By", value: `<@${updated.creatorId}>`, inline: true },
        { name: "🔔 Notification", value: updated.notificationRoleId ? `<@&${updated.notificationRoleId}>` : "No role ping", inline: true },
        { name: "👥 Player Limit", value: updated.capacity ? String(updated.capacity) : "Unlimited", inline: true },
        { name: `🟢 Going (${goingUsers.length}${updated.capacity ? `/${updated.capacity}` : ""})`, value: attendeeList(goingUsers), inline: false },
        { name: `🕒 Waitlist (${waitlistUsers.length})`, value: attendeeList(waitlistUsers), inline: false }
      ).setFooter({ text: "The Wizards of Ark • Community Event • RSVP below" });

    const state = updated.rsvps[interaction.user.id];
    const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
    const publicMessage = !privateControl && interaction.message.id === messageId
      ? interaction.message
      : channel && "messages" in channel ? await channel.messages.fetch(messageId).catch(() => null) : null;
    if (publicMessage) {
      await publicMessage.edit({
        embeds: [embed],
        components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("🌿 RSVP / Leave Event", REALM_PREFIX + ":community:announcement-rsvp:" + eventId, ButtonStyle.Success))]
      }).catch(() => null);
    }

    const personalButton = new ActionRowBuilder<ButtonBuilder>().addComponents(
      button(state === "going" ? "✓ You're Going — Leave Event" : state === "waitlist" ? "🕒 On Waitlist — Leave" : "🌿 RSVP Again",
        REALM_PREFIX + ":crp:" + eventId + ":" + channelId + ":" + messageId,
        state ? ButtonStyle.Secondary : ButtonStyle.Success)
    );
    const personalNotice = state === "going"
      ? `✅ You're registered for **${updated.title}**. This RSVP control is private to you.`
      : state === "waitlist"
        ? `🕒 You're on the waitlist for **${updated.title}**. This RSVP control is private to you.`
        : `You left **${updated.title}**. You can RSVP again whenever you're ready.`;
    await interaction.editReply({ content: personalNotice, components: [personalButton] });
    return true;
  }
  else if (section.startsWith("community:rsvp:")) {
    const eventId = section.slice("community:rsvp:".length);
    const updated = await rsvpCommunityEvent(eventId, interaction.guild!.id, interaction.user.id);
    if (!updated) await showEvents(interaction as ButtonInteraction, "❌ That community event is no longer open for RSVP.");
    else {
      const state = updated.rsvps[interaction.user.id];
      await showEvents(interaction as ButtonInteraction, state === "waitlist" ? "🕒 You are on the waitlist for **" + updated.title + "**." : state === "going" ? "✅ You are registered for **" + updated.title + "**." : "You left **" + updated.title + "**.");
    }
  }
  else if (section === "codex") await interaction.update(realmCodexHome());
  else if (section.startsWith("codex:")) await interaction.update(realmCodexSection(section.slice("codex:".length)));
  else if (section.startsWith("event:going:")) await markEventGoing(interaction as ButtonInteraction, section.slice("event:going:".length));
  else await showUnknown(interaction as ButtonInteraction, section);
  return true;
}

export function getRealmPanel() { return buildRealmPanel(); }
