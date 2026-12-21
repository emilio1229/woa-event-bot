import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  PermissionsBitField,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  type ButtonInteraction,
  type ChannelSelectMenuInteraction,
  type Interaction,
  type ModalSubmitInteraction,
  type RoleSelectMenuInteraction,
  type StringSelectMenuInteraction,
  type UserSelectMenuInteraction
} from "discord.js";
import { env } from "../config/env.js";
import { getBotCreatorId, getCouncilDmPreference, setCouncilDmPreference } from "../services/councilNotificationService.js";
import { raffleStore } from "../raffleStore.js";
import { sigilStore, SIGILS_PER_RAFFLE_ENTRY } from "../sigilStore.js";
import { buildActiveRaffleEmbed } from "../embedBuilder.js";
import { buildBalanceEmbed, buildShopComponents } from "../sigilUtils.js";
import { bountyStore, bountyWeeklyImage } from "../utils/bountyStore.js";
import { parseTime } from "../utils/timeParser.js";
import { getAdminTimezone, setAdminTimezone, COMMON_TIMEZONES, isValidIanaTimezone } from "../services/adminTimezoneService.js";
import { discordDirectoryService } from "../services/discordDirectoryService.js";
import { attachEventMessageId, createEvent, deleteEvent, endEvent, getEventById, updateEventDetails, getEventRsvpSummary, getUpcomingEvents } from "../services/eventService.js";
import { buildEventEmbed } from "../ui/eventEmbed.js";
import { buildEventRsvpButtons } from "../interactions/buttons/shared.js";
import { cleanBotMessages } from "../services/channelCleanupService.js";
import { buildRiddlePanel } from "./riddlePanel.js";
import { handleArcaneCouncilPanel } from "../arcane/council.js";
import { countPendingCommunityEvents, listPendingCommunityEvents, listApprovedCommunityEvents, getCommunityEvent, reviewCommunityEvent } from "../services/communityEventService.js";
import { countPendingCommunityRaffles, listPendingCommunityRaffles, getCommunityRaffle, reviewCommunityRaffle, approveCommunityRaffle } from "../services/communityRaffleService.js";
import { countPendingRuneBoundApprovals, listPendingRuneBoundApprovals, getRuneBoundApproval, approveRuneBoundMutation, rejectRuneBoundMutation } from "../services/runeBoundApprovalService.js";
import { getLicensedTraderDirectoryHistory, getLicensedTraderDirectoryOverview, getLicensedTraderDirectoryState, refreshLicensedTraderDirectoryCount, setLicensedTraderDirectoryAutoSync, setLicensedTraderAffiliation, syncLicensedTraderDirectory } from "../services/licensedTraderDirectoryService.js";
import { handleMysticWandererCouncilPanel } from "./mysticWandererCouncilPanel.js";

export const COUNCIL_PREFIX = "woa:council";
const BOUNTY_STATS = ["Health", "Stamina", "Oxygen", "Food", "Weight", "Melee"] as const;
type BountyDraft = { guildId: string; channelId: string; roleId: string; dinos: string[]; bonus: string | null; stats: string[] };
type PostingDraft = { kind: "event" | "raffle" | "bounty"; channelId: string; roleId: string | null };
const bountyDrafts = new Map<string, BountyDraft>();
const postingDrafts = new Map<string, PostingDraft>();
// Per-admin, per-submission destination chosen before a community event is approved.
const communityApprovalDrafts = new Map<string, { eventId: string; channelId: string }>();
const communityRaffleApprovalDrafts = new Map<string, { raffleId: string; channelId: string }>();
type RepostDraft = { kind: "official" | "community"; eventId: string; channelId: string };
const repostDrafts = new Map<string, RepostDraft>();

type CouncilUpdate = Exclude<NonNullable<Parameters<ButtonInteraction["update"]>[0]>, string>;

async function updateCouncilPanel(interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction, payload: CouncilUpdate) {
  if (interaction.isModalSubmit()) {
    if (interaction.isFromMessage()) {
      await interaction.deferUpdate();
      try {
        await interaction.editReply(payload as Parameters<typeof interaction.editReply>[0]);
      } catch (error) {
        if (!(error instanceof Error) || !/Unknown Message/i.test(error.message)) throw error;
        if (!interaction.replied && !interaction.deferred) {
          const content = "content" in payload ? payload.content ?? undefined : undefined;
          await interaction.reply({ content, flags: MessageFlags.Ephemeral });
        }
      }
      return;
    }
    if (!interaction.replied && !interaction.deferred) {
      const content = "content" in payload ? payload.content ?? undefined : undefined;
      await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    }
    return;
  }
  await interaction.update(payload);
}

export function isCouncilMember(interaction: Interaction) {
  if (!interaction.inGuild() || !interaction.member) return false;
  const member = interaction.member;
  if (member.permissions instanceof PermissionsBitField && member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  if (env.councilRoleIds.length === 0 || !("roles" in member)) return false;
  const roleIds = Array.isArray(member.roles) ? member.roles : member.roles.cache.keys();
  return Array.from(roleIds).some(roleId => env.councilRoleIds.includes(roleId));
}

export async function buildCouncilPanel(guildId: string) {
  const [eventCount, raffleCount, runeBoundCount] = await Promise.all([
    countPendingCommunityEvents(guildId), countPendingCommunityRaffles(guildId), countPendingRuneBoundApprovals(guildId)
  ]);
  const pendingCount = eventCount + raffleCount + runeBoundCount;
  const chamber = new EmbedBuilder()
    .setColor(0x35105C)
    .setAuthor({ name: "✦ WIZARDS, WARLOCKS & WITCHES  /  THE HIGH COUNCIL" })
    .setTitle("👑 THE HIGH COUNCIL CHAMBER")
    .setDescription("*The seat of stewardship, where the Realm is guided and its workings are kept in balance.*\n\nWelcome, Council. Every control is gathered here so the keepers of WoA can administer the community without memorizing commands.")
    .addFields(
      { name: "✧ REALM STEWARDSHIP", value: "Economy, rewards, statistics and configuration.", inline: true },
      { name: "✧ COMMUNITY AFFAIRS", value: "Events, raffles, weekly hunts and player submissions.", inline: true },
      { name: "✧ ARCANE ARCHIVES", value: "Riddles, Wizard progression and the Licensed Trader registry.", inline: true }
    ).setFooter({ text: "THE WIZARDS OF ARK  ✦  COUNCIL ACCESS ONLY" });
  const operations = new EmbedBuilder().setColor(0x542080).setTitle("🗝️ CHAMBERS OF ADMINISTRATION")
    .setDescription("*Select a chamber to open its controls. Existing Council permissions remain in force.*")
    .addFields(
      { name: "💎 ECONOMY & REWARDS", value: "Assign or inspect Sigils and review the reward shop.", inline: true },
      { name: "🎟️ RITUALS & EVENTS", value: "Manage giveaways, scheduled gatherings and the Weekly Hunt.", inline: true },
      { name: "📊 REALM OVERSIGHT", value: "Review activity, runtime settings and channel cleanup.", inline: true },
      { name: "🧩 ARCANE SCRIBE", value: "Create and manage community riddles and automatic controls.", inline: true },
      { name: "🔮 ARCANE REALM", value: "Oversee Wizards, Trials and game progression.", inline: true },
      { name: "🪄 TRADER'S REGISTRY", value: "Maintain licensed merchants, affiliations and directory sync.", inline: true }
    ).addFields({ name: "🔔 PENDING COUNCIL ACTIONS", value: pendingCount ? `**${pendingCount}** item${pendingCount === 1 ? "" : "s"} awaiting review across events, giveaways and RuneBound pricing.` : "All clear. No approvals are waiting right now.", inline: false })
    .setFooter({ text: "✦ THE HIGH COUNCIL CHAMBER  /  WIZARDS, WARLOCKS & WITCHES" });
  return { embeds: [chamber, operations], components: [
    new ActionRowBuilder<ButtonBuilder>().addComponents(button(pendingCount ? `🔔 Notifications • ${pendingCount}` : "🔔 Notifications", `${COUNCIL_PREFIX}:notifications`, pendingCount ? ButtonStyle.Danger : ButtonStyle.Secondary)),
    new ActionRowBuilder<ButtonBuilder>().addComponents(button("💎 Economy", `${COUNCIL_PREFIX}:economy`), button("🎟️ Raffles", `${COUNCIL_PREFIX}:raffles`), button("🏆 Events", `${COUNCIL_PREFIX}:events`), button("📜 Bounties", `${COUNCIL_PREFIX}:bounties`)),
    new ActionRowBuilder<ButtonBuilder>().addComponents(button("🎁 Rewards", `${COUNCIL_PREFIX}:rewards`), button("📊 Statistics", `${COUNCIL_PREFIX}:statistics`), button("⚙️ Configuration", `${COUNCIL_PREFIX}:configuration`), button("🧩 Riddles", `${COUNCIL_PREFIX}:riddles`)),
    new ActionRowBuilder<ButtonBuilder>().addComponents(button("🔮 Arcane Realm", `${COUNCIL_PREFIX}:arcane:home`), button("🛡️ Admin Access", `${COUNCIL_PREFIX}:admin-access`), button("🧹 Channel Cleanup", `${COUNCIL_PREFIX}:cleanup`), button("🪄 Licensed Traders", `${COUNCIL_PREFIX}:licensed-traders`), button("🧙 Mystic Wanderer", `${COUNCIL_PREFIX}:wanderer:home`)),
    new ActionRowBuilder<ButtonBuilder>().addComponents(button("🧮 RuneBound Pricing Approvals", `${COUNCIL_PREFIX}:runebound:review`, ButtonStyle.Success))
  ] };
}

async function showCouncilNotifications(interaction: ButtonInteraction) {
  const guildId = interaction.guildId ?? "";
  const [eventCount, raffleCount, runeBoundCount, eventRows, raffleRows, runeBoundRows] = await Promise.all([
    countPendingCommunityEvents(guildId), countPendingCommunityRaffles(guildId), countPendingRuneBoundApprovals(guildId),
    listPendingCommunityEvents(guildId, 20), listPendingCommunityRaffles(guildId, 10), listPendingRuneBoundApprovals(guildId, 10)
  ]);
  const [dmEnabled, creatorId] = await Promise.all([getCouncilDmPreference(guildId, interaction.user.id), getBotCreatorId(interaction.client)]);
  const isCreator = creatorId === interaction.user.id;
  const pendingEvents = eventRows.slice(0, 3);
  const total = eventCount + raffleCount + runeBoundCount;
  const embed = new EmbedBuilder().setColor(total ? 0x9A6A20 : 0x4C9A78).setTitle("🔔 COUNCIL NOTIFICATION CENTER")
    .setDescription(total ? `**${total} approval${total === 1 ? "" : "s"} need Council attention.** These counts update whenever you open or refresh this center. Reviewed items disappear automatically.` : "✨ **The Council is all caught up.** No player submissions or pricing requests are waiting for approval.");
  embed.addFields({ name: `🌿 COMMUNITY EVENT SUBMISSIONS • ${eventCount}`, value: pendingEvents.length ? pendingEvents.map(item => `**${item.title.slice(0, 120)}**\nSubmitted by <@${item.creatorId}> • Starts <t:${Math.floor(new Date(item.startAtIso).getTime() / 1000)}:R>`).join("\n\n") : "No event approvals waiting.", inline: false });
  embed.addFields({ name: `🎁 COMMUNITY GIVEAWAYS • ${raffleCount}`, value: raffleRows.length ? raffleRows.slice(0, 3).map(item => `**${item.name.slice(0, 120)}**\nHosted by <@${item.creatorId}> • <t:${Math.floor(item.createdAt.getTime() / 1000)}:R>`).join("\n\n") : "No giveaway approvals waiting.", inline: false });
  embed.addFields({ name: `🧮 RUNEBOUND PRICE APPROVALS • ${runeBoundCount}`, value: runeBoundRows.length ? runeBoundRows.slice(0, 3).map(item => `**${item.creatureName.slice(0, 120)}** • ${item.mutationPoints} mutation points\nSubmitted by <@${item.creatorId}> • <t:${Math.floor(item.createdAt.getTime() / 1000)}:R>`).join("\n\n") : "No RuneBound pricing approvals waiting.", inline: false });
  const rows: ActionRowBuilder<ButtonBuilder>[] = [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button(`🌿 Review Events (${eventCount})`, COUNCIL_PREFIX + ":community:review", eventCount ? ButtonStyle.Success : ButtonStyle.Secondary),
      button(`🎁 Review Giveaways (${raffleCount})`, COUNCIL_PREFIX + ":community-raffles:review", raffleCount ? ButtonStyle.Success : ButtonStyle.Secondary),
      button(`🧮 Review RuneBound (${runeBoundCount})`, COUNCIL_PREFIX + ":runebound:review", runeBoundCount ? ButtonStyle.Success : ButtonStyle.Secondary)
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(button(isCreator ? "👑 Creator DMs: Always On" : (dmEnabled ? "🔔 My DMs: On" : "🔕 My DMs: Off"), COUNCIL_PREFIX + ":notifications:dm-toggle", isCreator || dmEnabled ? ButtonStyle.Success : ButtonStyle.Secondary)),
    new ActionRowBuilder<ButtonBuilder>().addComponents(button("🔄 Refresh Notifications", COUNCIL_PREFIX + ":notifications", ButtonStyle.Secondary), backButton())
  ];
  await interaction.update({ embeds: [embed], components: rows });
}
export async function handleCouncilPanel(interaction: Interaction) {
  const supported = interaction.isButton() || interaction.isUserSelectMenu() || interaction.isRoleSelectMenu() || interaction.isStringSelectMenu() || interaction.isChannelSelectMenu() || interaction.isModalSubmit();
  if (!supported || !interaction.customId.startsWith(`${COUNCIL_PREFIX}:`)) return false;
  if (!isCouncilMember(interaction)) { await interaction.reply({ content: "⛔ Only the High Council may use this control.", flags: MessageFlags.Ephemeral }); return true; }
  if (interaction.customId.startsWith(`${COUNCIL_PREFIX}:wanderer:`)) return handleMysticWandererCouncilPanel(interaction);
  if (interaction.customId.startsWith("woa:council:arcane:")) { await handleArcaneCouncilPanel(interaction); return true; }
  if (interaction.isModalSubmit()) { await handleCouncilModal(interaction); return true; }
  if (interaction.isUserSelectMenu()) {
    if (interaction.customId === `${COUNCIL_PREFIX}:sigil:user`) await openSigilAdjustment(interaction);
    else if (interaction.customId === `${COUNCIL_PREFIX}:sigil:balance:user`) await openSigilBalance(interaction);
    else if (interaction.customId === `${COUNCIL_PREFIX}:licensed-traders:affiliation:user`) {
      const userId = interaction.values[0];
      const modal = new ModalBuilder().setCustomId(`${COUNCIL_PREFIX}:licensed-traders:affiliation:modal:${userId}`).setTitle("Set Tribe / Shop");
      const field = new TextInputBuilder().setCustomId("affiliation").setLabel("Tribe name or shop name").setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(80).setPlaceholder("Example: The Arcane Outpost");
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(field));
      await interaction.showModal(modal);
    }
    return true;
  }
  if (interaction.isRoleSelectMenu()) { await handleCouncilRoleSelect(interaction); return true; }
  if (interaction.isChannelSelectMenu()) { await handleCouncilChannelSelect(interaction); return true; }
  if (interaction.isStringSelectMenu()) { await handleCouncilStringSelect(interaction); return true; }
  const section = interaction.customId.slice(`${COUNCIL_PREFIX}:`.length);
  if (section === "home") await interaction.update(await buildCouncilPanel(interaction.guildId ?? ""));
  else if (section === "notifications") await showCouncilNotifications(interaction);
  else if (section === "notifications:dm-toggle") {
    const creatorId = await getBotCreatorId(interaction.client);
    if (creatorId === interaction.user.id) {
      await showCouncilNotifications(interaction);
    } else {
      const enabled = await setCouncilDmPreference(interaction.guildId ?? "", interaction.user.id);
      await showCouncilNotifications(interaction);
      await interaction.followUp({
        content: enabled ? "🔔 You will now receive High Council approval DMs." : "🔕 High Council approval DMs are now turned off for you.",
        flags: MessageFlags.Ephemeral
      }).catch(() => null);
    }
  }
  else if (section === "economy") await showEconomy(interaction);
  else if (section === "economy:assign") await startSigilAssignment(interaction);
  else if (section === "economy:balance") await startSigilBalanceLookup(interaction);
  else if (section === "raffles") await showRaffles(interaction);
  else if (section === "raffles:delivery") await showDeliveryTracking(interaction);
  else if (section === "community-raffles:review") await showCommunityRaffleReview(interaction);
  else if (section === "runebound:review") await showRuneBoundApprovalReview(interaction);
  else if (section.startsWith("runebound:approve:")) {
    const requestId = section.slice("runebound:approve:".length);
    const request = await getRuneBoundApproval(requestId);
    if (!request || request.guildId !== interaction.guildId || request.status !== "pending" || request.creatorId === interaction.user.id) await showRuneBoundApprovalReview(interaction, "That request is no longer pending or cannot be approved by its submitter.");
    else {
      const modal = new ModalBuilder().setCustomId(`${COUNCIL_PREFIX}:runebound:price:${requestId}`).setTitle("Approve RuneBound Price");
      modal.addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("price").setLabel("Final price incl. mutation surcharge").setPlaceholder("Known subtotal: " + request.baseSubtotal).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(10)),
        new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("note").setLabel("Council note (optional)").setPlaceholder("Optional explanation").setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(500))
      );
      await interaction.showModal(modal);
    }
  }
  else if (section.startsWith("runebound:reject:")) {
    const requestId = section.slice("runebound:reject:".length);
    const rejected = await rejectRuneBoundMutation(requestId, interaction.guildId ?? "", interaction.user.id, "The High Council declined this RuneBound pricing request.");
    if (rejected) {
      const member = await interaction.guild?.members.fetch(rejected.creatorId).catch(() => null);
      if (member) await member.send("❌ Your RuneBound pricing request for **" + rejected.creatureName + "** (" + rejected.mutationPoints + " mutation points) was declined by the High Council.").catch(() => null);
    }
    await showRuneBoundApprovalReview(interaction, rejected ? "❌ Pricing request rejected. The player was notified where DMs are available." : "That request was already reviewed or no longer exists.");
  }
  else if (section.startsWith("community-raffles:approve:")) { const raffleId=section.slice("community-raffles:approve:".length); const menu=new ChannelSelectMenuBuilder().setCustomId(`${COUNCIL_PREFIX}:community-raffles:channel:${raffleId}`).setPlaceholder("Choose the giveaway announcement channel").setMinValues(1).setMaxValues(1).setChannelTypes(ChannelType.GuildText,ChannelType.GuildAnnouncement); await interaction.update({content:"📣 Choose where the approved player giveaway should be posted.",embeds:[],components:[new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(menu),new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Back to review",`${COUNCIL_PREFIX}:community-raffles:review`,ButtonStyle.Secondary))]}); }
  else if (section.startsWith("community-raffles:no-role:")) await completeCommunityRaffleApproval(interaction,section.slice("community-raffles:no-role:".length),null);
  else if (section.startsWith("community-raffles:changes:") || section.startsWith("community-raffles:reject:")) { const parts=section.split(":"); const decision=parts[1]==="changes"?"changes_requested":"rejected"; const id=parts.slice(2).join(":"); const ok=await reviewCommunityRaffle(id,interaction.guildId??"",interaction.user.id,decision,decision==="changes_requested"?"Please update the giveaway details and resubmit.":"The Council declined this giveaway submission."); await showCommunityRaffleReview(interaction,ok?(decision==="changes_requested"?"📝 Changes requested.":"❌ Giveaway submission rejected."):"That submission was already reviewed or you cannot review your own submission."); }
  else if (section === "admin-access") await showAdminAccess(interaction);
  else if (section === "raffles:start") await startRaffleModal(interaction);
  else if (section === "raffles:end") await startRaffleEndPicker(interaction);
  else if (section === "events") await showEvents(interaction);
  else if (section === "events:repost") await showRepostActiveEvents(interaction);
  else if (section === "events:repost:no-role") await completeSingleEventRepost(interaction, null);
  else if (section === "community:review") await showCommunityReview(interaction);
  else if (section.startsWith("community:approve:")) {
    const eventId = section.slice("community:approve:".length);
    const channelMenu = new ChannelSelectMenuBuilder()
      .setCustomId(`${COUNCIL_PREFIX}:community:approve-channel:${eventId}`)
      .setPlaceholder("Choose the announcement channel")
      .setMinValues(1).setMaxValues(1)
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
    await interaction.update({ content: "📣 **Choose where this approved community event should be announced.**\n\nThe event will still appear in the public Realm Events panel. You can choose an additional channel so more members see it.", embeds: [], components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelMenu), new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Back to Events", `${COUNCIL_PREFIX}:community:review`, ButtonStyle.Secondary))] });
  }
  else if (section.startsWith("community:approve-no-tag:")) {
    const eventId = section.slice("community:approve-no-tag:".length);
    await completeCommunityApproval(interaction, eventId, null);
  }
  else if (section.startsWith("community:changes:") || section.startsWith("community:reject:")) {
    const parts = section.split(":");
    const action = parts[1];
    const eventId = parts.slice(2).join(":");
    const decision = action === "approve" ? "approved" : action === "changes" ? "changes_requested" : "rejected";
    const note = decision === "changes_requested" ? "Please revise the event details and resubmit." : decision === "rejected" ? "The Council declined this submission." : undefined;
    const reviewed = await reviewCommunityEvent(eventId, interaction.guildId ?? "", interaction.user.id, decision, note);
    await showEvents(interaction, reviewed ? (decision === "approved" ? "✅ Community event approved and added to Realm Events." : decision === "changes_requested" ? "📝 Changes requested; only the creator can see the review status." : "❌ Community event rejected.") : "That submission was already reviewed or no longer exists.");
  }
  else if (section === "events:start") await startEventModal(interaction);
  else if (section === "events:edit") await startEventEditPicker(interaction);
  else if (section === "events:end") await startEventEndPicker(interaction);
  else if (section === "event:no-role") await handleEventNoRole(interaction);
  else if (section === "events:no-role") await handleEventNoRole(interaction);
  else if (section === "bounties") await showBounties(interaction);
  else if (section === "bounties:start") await startBountyModal(interaction);
  else if (section === "rewards") await showRewards(interaction);
  else if (section === "riddles") await interaction.update(buildRiddlePanel());
  else if (section === "statistics") await showStatistics(interaction);
  else if (section === "configuration") await showConfiguration(interaction);
  else if (section === "configuration:timezone") await startTimezonePicker(interaction);
  else if (section === "configuration:timezone:custom") await startCustomTimezoneModal(interaction);
  else if (section === "cleanup") await showCleanup(interaction);
  else if (section === "licensed-traders") await showLicensedTraderDirectory(interaction);
  else if (section.startsWith("licensed-traders:")) await handleLicensedTraderDirectory(interaction, section.slice("licensed-traders:".length));
  else if (section.startsWith("cleanup:bot:")) await runCleanup(interaction, section.slice("cleanup:bot:".length));
  else if (section === "bounty:post") await postBounty(interaction, interaction.user.id);
  else if (section === "bounty:randomize") await randomizeAndPostBounty(interaction, interaction.user.id);
  else await interaction.update({ embeds: [new EmbedBuilder().setTitle("🏛️ Council").setDescription("Unknown Council panel.")], components: [backRow()] });
  return true;
}

function postingChannelMenu(kind: PostingDraft["kind"]) {
  const menu = new ChannelSelectMenuBuilder()
    .setCustomId(`${COUNCIL_PREFIX}:post:channel:${kind}`)
    .setPlaceholder(`Choose where to post the ${kind}`)
    .setMinValues(1)
    .setMaxValues(1);

  // Events are public announcements. Exclude threads so a council member cannot
  // select a thread the bot cannot access/send to, which otherwise causes 50001.
  if (kind === "event") {
    menu.setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
  } else {
    menu.setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.PublicThread, ChannelType.PrivateThread);
  }
  return menu;
}

async function handleCouncilChannelSelect(interaction: ChannelSelectMenuInteraction) {
  if (interaction.customId.startsWith(`${COUNCIL_PREFIX}:community-raffles:channel:`)) {
    const raffleId = interaction.customId.slice(`${COUNCIL_PREFIX}:community-raffles:channel:`.length);
    const channelId = interaction.values[0];
    const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isSendable() || !("guildId" in channel) || channel.guildId !== interaction.guildId) { await interaction.update({ content: "❌ That channel cannot receive the giveaway announcement.", embeds: [], components: [backButtonRow()] }); return; }
    const submission = await getCommunityRaffle(raffleId);
    if (!submission || submission.guildId !== interaction.guildId || submission.status !== "pending" || submission.creatorId === interaction.user.id) { await interaction.update({ content: "❌ That submission is no longer awaiting your review, or you cannot approve your own.", embeds: [], components: [backButtonRow()] }); return; }
    communityRaffleApprovalDrafts.set(interaction.user.id, { raffleId, channelId });
    const roleMenu = new RoleSelectMenuBuilder().setCustomId(`${COUNCIL_PREFIX}:community-raffles:role:${raffleId}`).setPlaceholder("Choose an optional notification role").setMinValues(1).setMaxValues(1);
    await interaction.update({ content: "📍 **Announcement channel:** <#" + channelId + ">\n\n🔔 Select the role to tag, or approve without a role ping.", embeds: [], components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(roleMenu), new ActionRowBuilder<ButtonBuilder>().addComponents(button("✅ Approve without tagging", `${COUNCIL_PREFIX}:community-raffles:no-role:${raffleId}`, ButtonStyle.Success), button("◀ Back to review", `${COUNCIL_PREFIX}:community-raffles:review`, ButtonStyle.Secondary))] });
    return;
  }
  if (interaction.customId.startsWith(`${COUNCIL_PREFIX}:events:repost-channel:`)) {
    const [, , , , kind, eventId] = interaction.customId.split(":");
    if ((kind !== "official" && kind !== "community") || !eventId) {
      await interaction.update({ content: "❌ That repost selection is invalid. Please start again.", embeds: [], components: [backButtonRow()] });
      return;
    }
    const active = await validateRepostEvent(interaction.guildId ?? "", kind, eventId);
    if (!active) {
      await interaction.update({ content: "❌ That event is no longer active or available to repost. Choose another event.", embeds: [], components: [backButtonRow()] });
      return;
    }
    const channelId = interaction.values[0];
    const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isSendable() || !("guildId" in channel) || channel.guildId !== interaction.guildId) {
      await interaction.update({ content: "❌ That channel cannot receive event announcements. Choose a text or announcement channel where the bot can send messages.", embeds: [], components: [backButtonRow()] });
      return;
    }
    repostDrafts.set(interaction.user.id, { kind, eventId, channelId });
    const roleMenu = new RoleSelectMenuBuilder()
      .setCustomId(`${COUNCIL_PREFIX}:events:repost:role`)
      .setPlaceholder("Choose an optional role to notify")
      .setMinValues(1).setMaxValues(1);
    await interaction.update({
      content: `📍 **Repost destination:** <#${channelId}>\n\n🔔 Choose an optional role to notify, or repost without a role ping. Only the selected event will be published.`,
      embeds: [],
      components: [
        new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(roleMenu),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          button("📣 Repost without ping", `${COUNCIL_PREFIX}:events:repost:no-role`, ButtonStyle.Success),
          button("◀ Back to Events", `${COUNCIL_PREFIX}:events`, ButtonStyle.Secondary)
        )
      ]
    });
    return;
  }
  if (interaction.customId.startsWith(`${COUNCIL_PREFIX}:community:approve-channel:`)) {
    const eventId = interaction.customId.slice(`${COUNCIL_PREFIX}:community:approve-channel:`.length);
    const channelId = interaction.values[0];
    const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isSendable() || !("guildId" in channel) || channel.guildId !== interaction.guildId) {
      await interaction.update({ content: "❌ That channel cannot receive announcements from the bot. Choose a text or announcement channel where the bot has permission to send messages.", embeds: [], components: [backButtonRow()] });
      return;
    }
    communityApprovalDrafts.set(interaction.user.id, { eventId, channelId });
    const roleMenu = new RoleSelectMenuBuilder()
      .setCustomId(`${COUNCIL_PREFIX}:community:approve-role:${eventId}`)
      .setPlaceholder("Choose an optional role to notify")
      .setMinValues(1).setMaxValues(1);
    await interaction.update({ content: `📍 **Announcement channel:** <#${channelId}>\n\n🔔 Choose a Discord role to tag, or approve without a role mention.`, embeds: [], components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(roleMenu), new ActionRowBuilder<ButtonBuilder>().addComponents(button("✅ Approve without tagging", `${COUNCIL_PREFIX}:community:approve-no-tag:${eventId}`, ButtonStyle.Success), button("◀ Back to Events", `${COUNCIL_PREFIX}:community:review`, ButtonStyle.Secondary))] });
    return;
  }
  if (interaction.customId === `${COUNCIL_PREFIX}:cleanup:channel`) {
    const channelId = interaction.values[0];
    await interaction.update({ embeds: [new EmbedBuilder().setColor(0x35105C).setTitle("🧹 CHANNEL CLEANUP").setDescription(`Selected channel: <#${channelId}>\n\nThis cleanup can **only delete messages authored by The Mystic Wanderer**.\n\n🔒 **Nothing in the database is deleted or changed.**`)], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("🧹 Clean Bot Messages", `${COUNCIL_PREFIX}:cleanup:bot:${channelId}`, ButtonStyle.Danger), button("◀ Choose Another", `${COUNCIL_PREFIX}:cleanup`, ButtonStyle.Secondary), button("✖ Cancel", `${COUNCIL_PREFIX}:home`, ButtonStyle.Secondary))] });
    return;
  }
  const match = interaction.customId.match(new RegExp(`^${COUNCIL_PREFIX.replace(":", "\\:")}:post:channel:(event|raffle|bounty)(?::no-role)?$`));
  if (!match) return;
  const kind = match[1] as PostingDraft["kind"]; const noRole = interaction.customId.endsWith(":no-role"); const channelId = interaction.values[0];
  const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isSendable()) { await interaction.update({ content: "❌ That channel cannot receive messages from the bot. Please choose another channel.", embeds: [], components: [backButtonRow()] }); return; }
  postingDrafts.set(interaction.user.id, { kind, channelId, roleId: null });
  if (noRole) { if (kind === "event") await interaction.showModal(buildEventModal(interaction.user.id)); return; }
  if (kind === "event") {
    const roleMenu = new RoleSelectMenuBuilder().setCustomId(`${COUNCIL_PREFIX}:event:role`).setPlaceholder("Choose the role to notify");
    const skip = button("No role to tag", `${COUNCIL_PREFIX}:event:no-role`, ButtonStyle.Secondary);
    await interaction.update({ content: `📍 **Event channel selected:** <#${channelId}>\n\n🔔 Choose the Discord role to notify, or skip the role tag.`, embeds: [], components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(roleMenu), new ActionRowBuilder<ButtonBuilder>().addComponents(skip, backButton())] }); return;
  }
  const roleMenu = new RoleSelectMenuBuilder().setCustomId(`${COUNCIL_PREFIX}:${kind}:role`).setPlaceholder(`Choose the role to notify for this ${kind}`).setMinValues(1).setMaxValues(1);
  await interaction.update({ content: `📍 **${kind[0].toUpperCase() + kind.slice(1)} channel selected:** <#${channelId}>\n\n🔔 Choose the Discord role to notify.`, embeds: [], components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(roleMenu), new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] });
}

function licensedTraderDirectoryRows(autoSyncEnabled: boolean) {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button(autoSyncEnabled ? "⏸ Pause Auto-Sync" : "▶ Resume Auto-Sync", COUNCIL_PREFIX + ":licensed-traders:toggle", autoSyncEnabled ? ButtonStyle.Danger : ButtonStyle.Success),
      button("🔄 Sync Now", COUNCIL_PREFIX + ":licensed-traders:sync"),
      button("📣 Repost List", COUNCIL_PREFIX + ":licensed-traders:repost", ButtonStyle.Success),
      button("📊 View Status", COUNCIL_PREFIX + ":licensed-traders:status")
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button("👁️ Preview Directory", COUNCIL_PREFIX + ":licensed-traders:preview"),
      button("🔎 Audit Traders", COUNCIL_PREFIX + ":licensed-traders:audit"),
      button("🛠️ Repair Messages", COUNCIL_PREFIX + ":licensed-traders:repair")
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button("🏷️ Set Tribe / Shop", COUNCIL_PREFIX + ":licensed-traders:affiliation"),
      button("🔢 Refresh Count", COUNCIL_PREFIX + ":licensed-traders:count"),
      button("📜 Sync History", COUNCIL_PREFIX + ":licensed-traders:history"),
      button("♻️ Rebuild Directory", COUNCIL_PREFIX + ":licensed-traders:rebuild", ButtonStyle.Secondary)
    ),
    backButtonRow()
  ];
}

async function licensedTraderDirectoryPayload(guild: NonNullable<ButtonInteraction["guild"]>, notice?: string, detail?: EmbedBuilder) {
  const state = await getLicensedTraderDirectoryState(guild.id);
  const enabled = state?.autoSyncEnabled ?? true;
  const description = [
    notice ?? null,
    "**Automatic role updates:** " + (enabled ? "🟢 Enabled" : "⏸️ Paused"),
    "**Active traders (last sync):** " + (state?.traderCount ?? 0),
    "**Directory messages:** " + (state?.pageCount ?? 0),
    "**Destination:** " + (state?.channelId ? "<#" + state.channelId + ">" : "#approved-traders"),
    "**Last successful sync:** " + (state?.lastSyncedAt ? "<t:" + Math.floor(state.lastSyncedAt.getTime() / 1000) + ":R>" : "Not recorded"),
    "**Last action:** " + (state?.lastAction ?? "No actions recorded"),
    state?.lastError ? "**Last error:** " + state.lastError : null
  ].filter(Boolean).join("\n");
  const status = new EmbedBuilder().setColor(0x7B2CBF).setTitle("🪄 LICENSED TRADER DIRECTORY")
    .setDescription(description).setFooter({ text: "The Wizards of Ark • High Council Controls" }).setTimestamp();
  return { embeds: detail ? [status, detail] : [status], components: licensedTraderDirectoryRows(enabled), allowedMentions: { parse: [] } };
}

async function showLicensedTraderDirectory(interaction: ButtonInteraction) {
  if (!interaction.guild) {
    await interaction.update({ content: "This control is only available inside a server.", embeds: [], components: [backButtonRow()] });
    return;
  }
  await interaction.update(await licensedTraderDirectoryPayload(interaction.guild));
}

async function handleLicensedTraderDirectory(interaction: ButtonInteraction, action: string) {
  const guild = interaction.guild;
  if (!guild) {
    await interaction.update({ content: "This control is only available inside a server.", embeds: [], components: [backButtonRow()] });
    return;
  }

  if (action === "affiliation") {
    const menu = new UserSelectMenuBuilder().setCustomId(`${COUNCIL_PREFIX}:licensed-traders:affiliation:user`).setPlaceholder("Choose the Licensed Trader to update").setMinValues(1).setMaxValues(1);
    await interaction.update({ embeds: [new EmbedBuilder().setColor(0x7B2CBF).setTitle("🏷️ SET TRADER TRIBE / SHOP").setDescription("Select the trader whose public Tribe / Shop affiliation you want to set. Only Council members can edit this information.")], components: [new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(menu), new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Back", `${COUNCIL_PREFIX}:licensed-traders`, ButtonStyle.Secondary))] });
    return;
  }

  if (action === "rebuild") {
    await interaction.update({
      embeds: [new EmbedBuilder().setColor(0x9b2226).setTitle("♻️ REBUILD LICENSED TRADER DIRECTORY")
        .setDescription("This deletes the directory messages currently tracked or recognized by the bot, then publishes a fresh set. Trader roles and member data will not be changed.\n\n**Continue with the rebuild?**")],
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
        button("♻️ Confirm Rebuild", COUNCIL_PREFIX + ":licensed-traders:rebuild:confirm", ButtonStyle.Danger),
        button("Cancel", COUNCIL_PREFIX + ":licensed-traders", ButtonStyle.Secondary)
      )]
    });
    return;
  }

  await interaction.deferUpdate();
  try {
    let notice = "";
    let detail: EmbedBuilder | undefined;

    if (action === "toggle") {
      const state = await getLicensedTraderDirectoryState(guild.id);
      const enabled = !(state?.autoSyncEnabled ?? true);
      await setLicensedTraderDirectoryAutoSync(guild.id, enabled, interaction.user.id);
      if (enabled) {
        await syncLicensedTraderDirectory(guild, { manual: true, actorId: interaction.user.id, action: "Auto-sync resumed" });
      }
      notice = enabled ? "🟢 Automatic directory updates are enabled again, and the directory has been synchronized." : "⏸️ Automatic directory updates are paused. Manual sync and repair remain available.";
    } else if (action === "sync") {
      await syncLicensedTraderDirectory(guild, { manual: true, actorId: interaction.user.id, action: "Manual sync" });
      notice = "✅ Manual directory sync completed.";
    } else if (action === "repost") {
      await syncLicensedTraderDirectory(guild, { manual: true, actorId: interaction.user.id, action: "Directory reposted" });
      notice = "📣 The Licensed Trader list has been reposted or refreshed in this server's #approved-traders channel.";
    } else if (action === "repair") {
      await syncLicensedTraderDirectory(guild, { manual: true, repairOnly: true, actorId: interaction.user.id, action: "Directory messages repaired" });
      notice = "🛠️ Repair completed. Missing pages were recovered and duplicate/stale pages cleaned up; existing trader entries were left unchanged.";
    } else if (action === "rebuild:confirm") {
      await syncLicensedTraderDirectory(guild, { manual: true, forceRebuild: true, actorId: interaction.user.id, action: "Directory rebuilt" });
      notice = "♻️ Rebuild completed. Fresh persistent messages have been published.";
    } else if (action === "count") {
      const overview = await refreshLicensedTraderDirectoryCount(guild, interaction.user.id);
      notice = "🔢 Public directory headers now show **" + overview.members.length + " active Licensed Trader" + (overview.members.length === 1 ? "" : "s") + "**. Trader entries were left unchanged; use Sync Now to refresh the roster.";
    } else if (action === "preview") {
      const overview = await getLicensedTraderDirectoryOverview(guild);
      const lines = overview.members.slice(0, 24).map((member, index) =>
        (index + 1) + ". <@" + member.id + "> — " + member.displayName.replace(/[\r\n]/g, " ").slice(0, 70)
      );
      detail = new EmbedBuilder().setColor(0x7B2CBF).setTitle("👁️ DIRECTORY PREVIEW")
        .setDescription(lines.length ? lines.join("\n") : "No active Licensed Traders were found.")
        .setFooter({ text: "Showing " + Math.min(overview.members.length, 24) + " of " + overview.members.length + " active traders" });
      notice = "Preview uses current Discord role assignments and does not publish changes.";
    } else if (action === "audit") {
      const overview = await getLicensedTraderDirectoryOverview(guild);
      detail = new EmbedBuilder().setColor(overview.missingPages || overview.duplicateMessages ? 0xe09f3e : 0x2a9d8f)
        .setTitle("🔎 DIRECTORY AUDIT")
        .addFields(
          { name: "Licensed Traders", value: String(overview.members.length), inline: true },
          { name: "Expected Pages", value: String(overview.expectedPages), inline: true },
          { name: "Found Pages", value: String(overview.foundPages), inline: true },
          { name: "Missing Pages", value: String(overview.missingPages), inline: true },
          { name: "Duplicate Messages", value: String(overview.duplicateMessages), inline: true },
          { name: "Missing Trader Entries", value: String(overview.missingTraderEntries), inline: true },
          { name: "Stale Trader Entries", value: String(overview.extraTraderEntries), inline: true },
          { name: "Role", value: overview.role ? "<@&" + overview.role.id + ">" : "Not found", inline: true },
          { name: "Channel", value: overview.channel ? "<#" + overview.channel.id + ">" : "Not found", inline: true }
        )
        .setDescription(overview.missingPages || overview.duplicateMessages
          ? "⚠️ Directory messages need structural repair. Use Repair Messages."
          : overview.missingTraderEntries || overview.extraTraderEntries
            ? "⚠️ Trader entries do not match current role assignments. Use Sync Now to refresh the roster."
            : "✅ Directory messages and trader entries match current role assignments.");
      notice = "Audit completed using current Discord membership and directory messages.";
    } else if (action === "history") {
      const history = await getLicensedTraderDirectoryHistory(guild.id);
      detail = new EmbedBuilder().setColor(0x7B2CBF).setTitle("📜 DIRECTORY SYNC HISTORY")
        .setDescription(history.length
          ? history.slice(-8).reverse().map(item =>
              "• <t:" + Math.floor(new Date(item.at).getTime() / 1000) + ":R> **" + item.action + "**" +
              (item.detail ? " — " + item.detail : "") + (item.actorId ? " • <@" + item.actorId + ">" : "")
            ).join("\n")
          : "No directory actions have been recorded yet.");
      notice = "Showing the most recent recorded directory actions.";
    } else if (action === "status") {
      notice = "Current directory status is shown below.";
    } else {
      notice = "Unknown Licensed Trader directory action.";
    }

    await interaction.editReply(await licensedTraderDirectoryPayload(guild, notice, detail));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    await interaction.editReply(await licensedTraderDirectoryPayload(guild, "❌ Directory action failed: " + message));
  }
}

async function showCleanup(interaction: ButtonInteraction) {
  const channelMenu = new ChannelSelectMenuBuilder().setCustomId(`${COUNCIL_PREFIX}:cleanup:channel`).setPlaceholder("Choose the channel to clean").setMinValues(1).setMaxValues(1).setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.PublicThread, ChannelType.PrivateThread);
  await interaction.update({ embeds: [new EmbedBuilder().setColor(0x35105C).setTitle("🧹 CHANNEL CLEANUP").setDescription("Choose a channel to clean.\n\n**Only messages authored by The Mystic Wanderer can be deleted.**\n\n🔒 Sigils, raffle entries, events, bounties, winners, users, and all other database records are never touched.")], components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelMenu), new ActionRowBuilder<ButtonBuilder>().addComponents(button("✖ Cancel", `${COUNCIL_PREFIX}:home`, ButtonStyle.Secondary))] });
}

async function runCleanup(interaction: ButtonInteraction, channelId: string) {
  await interaction.deferUpdate();
  try {
    const result = await cleanBotMessages(interaction.client, channelId);
    await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x35105C).setTitle("🧹 CLEANUP COMPLETE").setDescription(`Channel: <#${channelId}>\n\n**Messages scanned:** ${result.scanned}\n**Bot messages deleted:** ${result.deleted}\n**Messages that could not be deleted:** ${result.failed}\n\n🔒 No database records were changed.`)], components: [backButtonRow()] });
  } catch (error) {
    await interaction.editReply({ content: `❌ Cleanup failed: ${error instanceof Error ? error.message : "Unknown error"}`, embeds: [], components: [backButtonRow()] });
  }
}

async function completeCommunityApproval(interaction: ButtonInteraction | RoleSelectMenuInteraction, eventId: string, roleId: string | null) {
  const draft = communityApprovalDrafts.get(interaction.user.id);
  if (!draft || draft.eventId !== eventId) {
    await interaction.update({ content: "❌ That approval setup expired. Please reopen the submission and choose an announcement channel.", embeds: [], components: [backButtonRow()] });
    return;
  }
  const event = await reviewCommunityEvent(eventId, interaction.guildId ?? "", interaction.user.id, "approved", undefined, roleId);
  communityApprovalDrafts.delete(interaction.user.id);
  if (!event) {
    await interaction.update({ content: "That submission was already reviewed or no longer exists.", embeds: [], components: [backButtonRow()] });
    return;
  }
  let announcementSent = false;
  try {
    const channel = await interaction.client.channels.fetch(draft.channelId).catch(() => null);
    if (channel && channel.isSendable() && "guildId" in channel && channel.guildId === interaction.guildId) {
      const goingUsers = Object.entries(event.rsvps).filter(([, state]) => state === "going").map(([userId]) => userId);
      const waitlistUsers = Object.entries(event.rsvps).filter(([, state]) => state === "waitlist").map(([userId]) => userId);
      const attendeeList = (ids: string[]) => ids.length ? ids.slice(0, 15).map(id => `<@${id}>`).join(", ") + (ids.length > 15 ? ` +${ids.length - 15} more` : "") : "No one yet";
      const eventEmbed = new EmbedBuilder().setColor(0x7B2CBF).setAuthor({ name: "✦ THE WIZARDS OF ARK • COMMUNITY GATHERING" }).setTitle(`🌿 ${event.title}`)
        .setDescription([`🗺️ **Map / Location:** ${event.mapLocation}`, `🏷️ **Category:** ${event.category}`, `🗓️ **Start:** <t:${event.startAtUnix}:F>`, event.description].join("\n\n"))
        .addFields(
          { name: "⏳ Countdown", value: `<t:${event.startAtUnix}:R>`, inline: true },
          { name: "🧙 Hosted By", value: `<@${event.creatorId}>`, inline: true },
          { name: "🔔 Notification", value: roleId ? `<@&${roleId}>` : "No role ping", inline: true },
          { name: "👥 Player Limit", value: event.capacity ? String(event.capacity) : "Unlimited", inline: true },
          { name: `🟢 Going (${goingUsers.length}${event.capacity ? `/${event.capacity}` : ""})`, value: attendeeList(goingUsers), inline: false },
          { name: `🕒 Waitlist (${waitlistUsers.length})`, value: attendeeList(waitlistUsers), inline: false }
        )
        .setFooter({ text: "The Wizards of Ark • Community Event • RSVP below" });
      const rsvpButton = new ButtonBuilder().setCustomId(`woa:realm:community:announcement-rsvp:${event.id}`).setLabel("🌿 RSVP / Leave Event").setStyle(ButtonStyle.Success);
      const announcement = await channel.send({ content: roleId ? `<@&${roleId}>` : undefined, embeds: [eventEmbed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(rsvpButton)], allowedMentions: { parse: [], roles: roleId ? [roleId] : [], users: [event.creatorId] } });
      if (roleId) await announcement.edit({ content: null, allowedMentions: { parse: [], roles: [] } });
      announcementSent = true;
    }
  } catch (error) {
    console.error(`Could not announce approved community event ${eventId}:`, error);
  }
  const destination = `<#${draft.channelId}>`;
  const notice = announcementSent
    ? `✅ **${event.title}** approved and announced in ${destination}${roleId ? ` with a ping for <@&${roleId}>` : " without a role ping"}. It is also available in Realm Events.`
    : `✅ **${event.title}** approved and added to Realm Events, but the announcement could not be sent to ${destination}. Check the bot's channel permissions.`;
  await interaction.update({ content: notice, embeds: [], components: [backButtonRow()], allowedMentions: { parse: [], roles: [] } });
}

async function handleCouncilRoleSelect(interaction: RoleSelectMenuInteraction) {
  const roleId = interaction.values[0] ?? null;
  if (interaction.customId.startsWith(`${COUNCIL_PREFIX}:community-raffles:role:`)) { const raffleId = interaction.customId.slice(`${COUNCIL_PREFIX}:community-raffles:role:`.length); await completeCommunityRaffleApproval(interaction, raffleId, roleId); return; }
  if (interaction.customId === `${COUNCIL_PREFIX}:events:repost:role`) {
    await completeSingleEventRepost(interaction, roleId);
    return;
  }
  if (interaction.customId.startsWith(`${COUNCIL_PREFIX}:community:approve-role:`)) {
    const eventId = interaction.customId.slice(`${COUNCIL_PREFIX}:community:approve-role:`.length);
    const draft = communityApprovalDrafts.get(interaction.user.id);
    if (!draft || draft.eventId !== eventId) { await interaction.update({ content: "❌ That approval setup expired. Please reopen the submission and choose an announcement channel.", embeds: [], components: [backButtonRow()] }); return; }
    await completeCommunityApproval(interaction, eventId, roleId);
    return;
  }
  if (interaction.customId === `${COUNCIL_PREFIX}:event:role`) {
    const draft = postingDrafts.get(interaction.user.id); if (!draft || draft.kind !== "event") { await interaction.update({ content: "❌ That event setup expired. Start the event again.", embeds: [], components: [backButtonRow()] }); return; } draft.roleId = roleId; await interaction.showModal(buildEventModal(interaction.user.id)); return;
  }
  if (interaction.customId === `${COUNCIL_PREFIX}:raffle:role`) {
    const draft = postingDrafts.get(interaction.user.id); if (!draft || draft.kind !== "raffle") { await interaction.update({ content: "❌ That giveaway setup expired. Start it again.", embeds: [], components: [backButtonRow()] }); return; } draft.roleId = roleId; await interaction.showModal(buildRaffleModal(interaction.user.id)); return;
  }
  if (interaction.customId === `${COUNCIL_PREFIX}:bounty:role`) {
    const draft = postingDrafts.get(interaction.user.id); if (!draft || draft.kind !== "bounty") { await interaction.update({ content: "❌ That bounty setup expired. Start the bounty again.", embeds: [], components: [backButtonRow()] }); return; } draft.roleId = roleId; await interaction.showModal(buildBountyModal(interaction.user.id));
  }
}

async function handleCouncilStringSelect(interaction: StringSelectMenuInteraction) {
  if (interaction.customId === "woa:council:admin-access:member") {
    const guild = interaction.guild;
    const highWizardsRole = guild?.roles.cache.get("1459963312895955064") ?? guild?.roles.cache.find(role => role.name.toLowerCase() === "high wizards");
    const member = await guild?.members.fetch(interaction.values[0]).catch(() => null);
    if (!member || member.user.bot || !highWizardsRole || !member.roles.cache.has(highWizardsRole.id)) { await showAdminAccess(interaction); return; }
    const allRoles = member.roles.cache.filter(role => role.id !== interaction.guildId).map(role => role.name);
    const embed = new EmbedBuilder().setColor(0x7B2CBF).setTitle("🛡️ HIGH WIZARDS ACCESS DETAILS").setDescription(member.toString() + "\n\n**High Wizards role:** Yes\n**All assigned roles:** " + (allRoles.join(", ") || "None") + "\n\nThis directory lists members holding the High Wizards role.");
    await interaction.update({ embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ High Wizards Directory", "woa:council:admin-access", ButtonStyle.Secondary), backButton())] });
    return;
  }

  if (interaction.customId === `${COUNCIL_PREFIX}:events:repost:select`) {
    const [kind, eventId] = interaction.values[0].split(":");
    if ((kind !== "official" && kind !== "community") || !eventId || !await validateRepostEvent(interaction.guildId ?? "", kind, eventId)) {
      await interaction.update({ content: "❌ That event is no longer active or available to repost. Choose another event.", embeds: [], components: [backButtonRow()] });
      return;
    }
    const channelMenu = new ChannelSelectMenuBuilder()
      .setCustomId(`${COUNCIL_PREFIX}:events:repost-channel:${kind}:${eventId}`)
      .setPlaceholder("Choose where to repost this event")
      .setMinValues(1).setMaxValues(1)
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
    await interaction.update({
      content: `📣 **Selected event:** ${kind === "official" ? "🏆" : "🌿"} **${(await validateRepostEvent(interaction.guildId ?? "", kind, eventId))?.title ?? "Event"}**\n\nChoose the channel for this single repost.`,
      embeds: [],
      components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelMenu), new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Back to event list", `${COUNCIL_PREFIX}:events:repost`, ButtonStyle.Secondary))]
    });
    return;
  }
  if (interaction.customId === `${COUNCIL_PREFIX}:events:edit:select`) { await startEventEditModal(interaction, interaction.values[0]); return; }
  if (interaction.customId === `${COUNCIL_PREFIX}:events:end:select`) { await endOfficialEvent(interaction, interaction.values[0]); return; }
  if (interaction.customId === `${COUNCIL_PREFIX}:raffle:end:select`) { await endRaffleForCouncil(interaction, interaction.values[0]); return; }
  if (interaction.customId === `${COUNCIL_PREFIX}:configuration:timezone:select`) {
    const timezone = interaction.values[0];
    try {
      await setAdminTimezone(interaction.guildId ?? "", interaction.user.id, timezone);
      await showConfiguration(interaction, `✅ Your timezone is now **${timezone}**. All future times you enter will use this timezone.`);
    } catch (error) {
      await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("⚙️ Configuration").setDescription(`❌ ${error instanceof Error ? error.message : "Unable to save your timezone."}`)], components: [backButtonRow()] });
    }
    return;
  }
  if (interaction.customId.startsWith(`${COUNCIL_PREFIX}:bounty:stat:`)) {
    const index = Number(interaction.customId.split(":").at(-1)); const draft = bountyDrafts.get(interaction.user.id);
    if (!draft || !Number.isInteger(index) || index < 0 || index > 3) { await interaction.update({ embeds: [new EmbedBuilder().setTitle("📜 Bounty").setDescription("❌ That bounty draft has expired. Start the bounty again.")], components: [backButtonRow()] }); return; }
    draft.stats[index] = interaction.values[0]; await showBountyStatPicker(interaction, interaction.user.id);
  }
}

async function handleCouncilModal(interaction: ModalSubmitInteraction) {
  const id = interaction.customId; const guild = interaction.guild; if (!guild) return;
  if (id.startsWith(`${COUNCIL_PREFIX}:runebound:price:`)) {
    const requestId = id.slice(`${COUNCIL_PREFIX}:runebound:price:`.length);
    const rawPrice = interaction.fields.getTextInputValue("price").trim();
    const note = interaction.fields.getTextInputValue("note").trim() || null;
    const price = /^\d+$/.test(rawPrice) ? Number(rawPrice) : NaN;
    if (!Number.isSafeInteger(price) || price <= 0 || price > 2147483647) {
      await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🧮 RuneBound Approval").setDescription("❌ Enter a positive whole-number final minimum price. No approval was saved.")], components: [backButtonRow()] });
      return;
    }
    const request = await getRuneBoundApproval(requestId);
    if (!request || request.guildId !== guild.id || request.status !== "pending" || request.creatorId === interaction.user.id) {
      await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🧮 RuneBound Approval").setDescription("❌ That request is no longer pending or cannot be approved by its submitter.")], components: [backButtonRow()] });
      return;
    }
    if (price < request.baseSubtotal) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🧮 RuneBound Approval").setDescription("❌ The approved final price cannot be below the known subtotal of " + request.baseSubtotal.toLocaleString("en-GB") + " points. Include the mutation surcharge and try again.")], components: [backButtonRow()] }); return; }
    const approved = await approveRuneBoundMutation(requestId, guild.id, interaction.user.id, price, note);
    if (!approved) {
      await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🧮 RuneBound Approval").setDescription("❌ Another Council member already reviewed this request.")], components: [backButtonRow()] });
      return;
    }
    const member = await guild.members.fetch(approved.creatorId).catch(() => null);
    if (member) await member.send("✅ The High Council approved the RuneBound minimum sale price for **" + approved.creatureName + "** (" + approved.mutationPoints + " mutation points): **" + price.toLocaleString("en-GB") + " points**." + (note ? "\nCouncil note: " + note : "")).catch(() => null);
    await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setColor(0x4C9A78).setTitle("✅ RUNEBOUND PRICE APPROVED").setDescription("**Creature:** " + approved.creatureName + "\n**Mutation total:** " + approved.mutationPoints + "\n**Approved minimum:** **" + price.toLocaleString("en-GB") + " points**\n**Reviewed by:** <@" + interaction.user.id + ">" + (note ? "\n**Council note:** " + note : "") + "\n\nThe player was notified where DMs are available.")], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("🧮 Review More Requests", COUNCIL_PREFIX + ":runebound:review"), backButton())] });
    return;
  }
  if (id.startsWith(`${COUNCIL_PREFIX}:licensed-traders:affiliation:modal:`)) {
    const userId = id.slice(`${COUNCIL_PREFIX}:licensed-traders:affiliation:modal:`.length);
    const member = await guild.members.fetch(userId).catch(() => null);
    const traderRole = guild.roles.cache.find(role => role.name === "Licensed Trader");
    if (!member || !traderRole || !member.roles.cache.has(traderRole.id) || member.user.bot) {
      await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🏷️ Trader Affiliation").setDescription("❌ That member is not currently an approved Licensed Trader. No changes were made.")], components: [backButtonRow()] });
      return;
    }
    const affiliation = interaction.fields.getTextInputValue("affiliation").trim().replace(/@/g, "＠");
    await setLicensedTraderAffiliation(guild.id, userId, affiliation, interaction.user.id);
    await syncLicensedTraderDirectory(guild, { manual: true, actorId: interaction.user.id, action: affiliation ? "Trader affiliation published" : "Trader affiliation removed" });
    await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setColor(0x7B2CBF).setTitle("✅ TRADER AFFILIATION SAVED").setDescription(`${member} — **${affiliation || "Affiliation cleared"}**\n\nThe public Approved Traders directory has been refreshed.`)], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("🏷️ Edit Another", `${COUNCIL_PREFIX}:licensed-traders:affiliation`), button("◀ Trader Directory", `${COUNCIL_PREFIX}:licensed-traders`, ButtonStyle.Secondary))], allowedMentions: { parse: [] } });
    return;
  }
  if (id === `${COUNCIL_PREFIX}:configuration:timezone:custom:${interaction.user.id}`) {
    const timezone = interaction.fields.getTextInputValue("timezone").trim();
    if (!timezone || !isValidIanaTimezone(timezone)) {
      await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🌎 My Timezone").setDescription("❌ That timezone is not valid. Use an IANA timezone such as **America/Phoenix**, **Europe/London**, or **Africa/Johannesburg**.")], components: [backButtonRow()] });
      return;
    }
    try {
      await setAdminTimezone(guild.id, interaction.user.id, timezone);
      await showConfiguration(interaction, `✅ Your timezone is now **${timezone}**. All future times you enter will use this timezone.`);
    } catch (error) {
      await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🌎 My Timezone").setDescription(`❌ ${error instanceof Error ? error.message : "Unable to save your timezone."}`)], components: [backButtonRow()] });
    }
    return;
  }
  if (id.startsWith(`${COUNCIL_PREFIX}:sigil:modal:`)) {
    const userId = id.slice(`${COUNCIL_PREFIX}:sigil:modal:`.length); const amount = Number.parseInt(interaction.fields.getTextInputValue("amount").trim(), 10); const reason = interaction.fields.getTextInputValue("reason").trim();
    if (!Number.isInteger(amount) || amount === 0 || !reason) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("💎 Economy").setDescription("❌ Enter a non-zero whole-number amount and a reason.")], components: [backButtonRow()] }); return; }
    try {
      const updated = await sigilStore.award(guild.id, userId, amount, reason, interaction.user.id); const target = await guild.members.fetch(userId).catch(() => null);
      const embed = buildBalanceEmbed(target?.user ?? interaction.user, updated.balance, updated.transactions.slice(0, 5), amount > 0 ? "✨ Sigils Awarded" : "🜂 Sigils Removed", `${target ? target.toString() : `<@${userId}>`} has been ${amount > 0 ? "granted" : "charged"} **${Math.abs(amount)}** sigils.`);
      await updateCouncilPanel(interaction, { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("💎 Adjust Another", `${COUNCIL_PREFIX}:economy:assign`), backButton())] });
    } catch (error) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("💎 Economy").setDescription(`❌ ${error instanceof Error ? error.message : "Unable to update the sigil ledger."}`)], components: [backButtonRow()] }); }
    return;
  }
  if (id.startsWith(`${COUNCIL_PREFIX}:event:edit:modal:`)) {
    const eventId = id.slice(`${COUNCIL_PREFIX}:event:edit:modal:`.length);
    const event = await getEventById(eventId);
    if (!event || event.guildId !== guild.id || event.startAtUnix <= Math.floor(Date.now() / 1000)) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🏆 Events").setDescription("❌ That event is no longer available to edit.")], components: [backButtonRow()] }); return; }
    const title = interaction.fields.getTextInputValue("title").trim();
    const time = interaction.fields.getTextInputValue("time").trim();
    const description = interaction.fields.getTextInputValue("description").trim();
    const notes = interaction.fields.getTextInputValue("notes").trim() || null;
    const millis = parseTime(time, event.timezone);
    if (!title || !description || millis === null || Number.isNaN(millis) || millis <= Date.now()) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🏆 Edit Event").setDescription("❌ Enter a title, description, and valid future start time. Nothing was changed.")], components: [backButtonRow()] }); return; }
    const updated = await updateEventDetails(event.id, { title, description, notes, startAtIso: new Date(millis).toISOString(), startAtUnix: Math.floor(millis / 1000) });
    if (!updated) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🏆 Edit Event").setDescription("❌ The event could not be found. Nothing was changed.")], components: [backButtonRow()] }); return; }
    try {
      const channel = await interaction.client.channels.fetch(updated.channelId);
      if (!channel || !channel.isTextBased() || !("messages" in channel) || !updated.messageId) throw new Error("The original event announcement could not be located.");
      const message = await channel.messages.fetch(updated.messageId);
      await message.edit({ embeds: [buildEventEmbed(updated)], components: [buildEventRsvpButtons(updated.id)] });
    } catch (error) {
      console.error("Council event announcement edit failed:", error);
      await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🏆 Edit Event").setDescription("⚠️ The event details were saved, but the original Discord announcement could not be updated. Check bot channel access.")], components: [backButtonRow()] }); return;
    }
    await showEvents(interaction, "✅ Updated **" + updated.title + "**. Existing RSVPs were preserved.");
    return;
  }
  if (id.startsWith(`${COUNCIL_PREFIX}:event:modal:`)) {
    const userId = id.slice(`${COUNCIL_PREFIX}:event:modal:`.length); const draft = postingDrafts.get(userId);
    if (!draft || draft.kind !== "event") { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🏆 Events").setDescription("❌ That event setup expired. Start the event again.")], components: [backButtonRow()] }); return; }
    const channel = await interaction.client.channels.fetch(draft.channelId).catch(() => null);
    if (!channel || !channel.isSendable()) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🏆 Events").setDescription("❌ The selected posting channel is unavailable or the bot cannot send there.")], components: [backButtonRow()] }); return; }
    const title = interaction.fields.getTextInputValue("title").trim(); const time = interaction.fields.getTextInputValue("time").trim(); const description = interaction.fields.getTextInputValue("description").trim(); const notes = interaction.fields.getTextInputValue("notes").trim() || null;
    const timezone = await getAdminTimezone(guild.id, interaction.user.id);
    if (!timezone) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🌎 My Timezone").setDescription("⚠️ Your timezone is not set. Choose it once below before creating scheduled events.")], components: timezonePickerComponents() }); return; }
    const millis = parseTime(time, timezone);
    if (!title || !description || millis === null || Number.isNaN(millis) || millis <= Date.now()) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🏆 Events").setDescription("❌ Please provide a title, description, and valid future event time.")], components: [backButtonRow()] }); return; }
    // IMPORTANT: the selected posting channel lives in the draft. The modal interaction's
    // channel is the Council panel channel and must never be used for the public announcement.
    const eventChannelId = draft.channelId;
    const event = await createEvent({ guildId: guild.id, channelId: eventChannelId, title, description, notes, hostId: interaction.user.id, creatorId: interaction.user.id, timezone, startAtIso: new Date(millis).toISOString(), startAtUnix: Math.floor(millis / 1000) });

    // The public event message always gets the single supported RSVP action: Going.
    try {
      const announcement = await channel.send({
        content: draft.roleId && /^\\d{17,20}$/.test(draft.roleId) ? `<@&${draft.roleId}>` : undefined,
        embeds: [buildEventEmbed(event)],
        components: [buildEventRsvpButtons(event.id)],
        allowedMentions: draft.roleId && /^\\d{17,20}$/.test(draft.roleId)
          ? { roles: [draft.roleId] }
          : { parse: [] }
      });

      await attachEventMessageId(event.id, announcement.id);
    } catch (error) {
      await deleteEvent(event.id).catch(() => undefined);
      console.error("Council event post failed:", error);
      const missingAccess = error && typeof error === "object" && "code" in error && (error as { code?: number }).code === 50001;
      await updateCouncilPanel(interaction, {
        embeds: [new EmbedBuilder().setTitle("🏆 Events").setDescription(
          missingAccess
            ? "❌ The bot does not have access to the selected event channel. Choose a normal text/announcement channel where The Mystic Wanderer has **View Channel** and **Send Messages** permission."
            : `❌ The event could not be posted: ${error instanceof Error ? error.message : "Unknown Discord error."}`
        )],
        components: [backButtonRow()]
      });
      return;
    }

    // attachEventMessageId is handled immediately after the announcement is sent.
    postingDrafts.delete(userId);
    await showEvents(interaction, `✨ **Event created:** ${event.title} in <#${eventChannelId}>`);
    return;
  }
  if (id.startsWith(`${COUNCIL_PREFIX}:raffle:modal:`)) {
    const userId = id.slice(`${COUNCIL_PREFIX}:raffle:modal:`.length); const draft = postingDrafts.get(userId);
    if (!draft || draft.kind !== "raffle" || !draft.roleId) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🎟️ Raffles").setDescription("❌ That giveaway setup expired or has no notification role. Start it again.")], components: [backButtonRow()] }); return; }
    const channel = await interaction.client.channels.fetch(draft.channelId).catch(() => null);
    if (!channel || !channel.isSendable()) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🎟️ Raffles").setDescription("❌ The selected posting channel is unavailable or the bot cannot send there.")], components: [backButtonRow()] }); return; }
    const prize = interaction.fields.getTextInputValue("prize").trim(); const duration = interaction.fields.getTextInputValue("duration").trim(); const name = interaction.fields.getTextInputValue("name").trim() || "WoA Community Giveaway";
    const timezone = await getAdminTimezone(guild.id, interaction.user.id);
    if (!timezone) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🌎 My Timezone").setDescription("⚠️ Your timezone is not set. Choose it once below before creating scheduled giveaways.")], components: timezonePickerComponents() }); return; }
    const endsAt = parseTime(duration, timezone);
    if (!prize || endsAt === null || Number.isNaN(endsAt) || endsAt <= Date.now()) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🎟️ Raffles").setDescription("❌ Provide a prize and a valid future end time.")], components: [backButtonRow()] }); return; }
    const raffle = await raffleStore.create({ guildId: guild.id, channelId: draft.channelId, name, prize, endsAt, tagRole: draft.roleId, invocationText: "Ancient sigils awaken, humming softly in the astral dark.", ritualType: "soul-binding", entries: [], boundUsers: [] });
    const announcement = await channel.send({ embeds: [new EmbedBuilder().setTitle("🔮 THE RITUAL BEGINS").setDescription(`A WoA community giveaway has begun.\n\n⟐ **Name:** ${name}\n⟐ **Notification:** <@&${draft.roleId}>\n🎁 **Offering:** ${prize}`).setColor(0x35105C)], allowedMentions: { roles: [draft.roleId] } });
    const message = await channel.send({ embeds: [buildActiveRaffleEmbed(raffle)], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("🔮 Join Giveaway", "bindSoul"), button("⚫ Leave Giveaway", "unbindSoul", ButtonStyle.Secondary))], files: ["./assets/woa_ritual_bg.png"] });
    await raffleStore.setMessageId(raffle.id, message.id); postingDrafts.delete(userId); await showRaffles(interaction); return;
  }
  if (id.startsWith(`${COUNCIL_PREFIX}:bounty:modal:`)) {
    const userId = id.slice(`${COUNCIL_PREFIX}:bounty:modal:`.length); const draft = postingDrafts.get(userId);
    if (!draft || draft.kind !== "bounty" || !draft.roleId) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("📜 Bounties").setDescription("❌ That bounty setup expired or has no notification role. Start it again.")], components: [backButtonRow()] }); return; }
    const dinos = interaction.fields.getTextInputValue("dinos").split(",").map(value => value.trim()).filter(Boolean); const bonus = interaction.fields.getTextInputValue("bonus").trim() || null;
    if (dinos.length !== 4 || dinos.some(dino => dino.length < 1)) { await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("📜 Bounties").setDescription("❌ Enter exactly four dino names separated by commas.")], components: [backButtonRow()] }); return; }
    bountyDrafts.set(userId, { guildId: guild.id, channelId: draft.channelId, roleId: draft.roleId, dinos, bonus, stats: ["Melee", "Melee", "Melee", "Melee"] }); postingDrafts.delete(userId); await showBountyStatPicker(interaction, userId);
  }
}

function buildEventModal(userId: string) { const modal = new ModalBuilder().setCustomId(`${COUNCIL_PREFIX}:event:modal:${userId}`).setTitle("Create WoA Event"); modal.addComponents(inputRow("title", "Event title", "e.g. Shoulder Pet Battle", TextInputStyle.Short), inputRow("time", "Start time", "e.g. Friday 7pm or tomorrow 6pm", TextInputStyle.Short), inputRow("description", "Description", "What is happening? Include the important details.", TextInputStyle.Paragraph), inputRow("notes", "Notes", "Optional extra notes for players", TextInputStyle.Paragraph, false)); return modal; }
function buildRaffleModal(userId: string) { const modal = new ModalBuilder().setCustomId(`${COUNCIL_PREFIX}:raffle:modal:${userId}`).setTitle("Create Community Giveaway"); modal.addComponents(inputRow("prize", "Prize", "What is being given away?", TextInputStyle.Short), inputRow("duration", "End time", "e.g. 2h or tomorrow 7pm", TextInputStyle.Short), inputRow("name", "Giveaway name", "Optional", TextInputStyle.Short, false)); return modal; }
function buildBountyModal(userId: string) { const modal = new ModalBuilder().setCustomId(`${COUNCIL_PREFIX}:bounty:modal:${userId}`).setTitle("Start Weekly Bounty"); modal.addComponents(inputRow("dinos", "Four dinos", "Dino 1, Dino 2, Dino 3, Dino 4", TextInputStyle.Paragraph), inputRow("bonus", "Bonus", "Optional bonus", TextInputStyle.Short, false)); return modal; }
function buildCustomTimezoneModal(userId: string) { const modal = new ModalBuilder().setCustomId(`${COUNCIL_PREFIX}:configuration:timezone:custom:${userId}`).setTitle("Set My Timezone"); modal.addComponents(inputRow("timezone", "IANA timezone", "e.g. America/Phoenix", TextInputStyle.Short)); return modal; }

function timezonePickerComponents() {
  const menu = new StringSelectMenuBuilder().setCustomId(`${COUNCIL_PREFIX}:configuration:timezone:select`).setPlaceholder("Select your timezone").setMinValues(1).setMaxValues(1).addOptions(COMMON_TIMEZONES.map(([label, value]) => ({ label, value })));
  return [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
    new ActionRowBuilder<ButtonBuilder>().addComponents(button("✏️ Other Timezone", `${COUNCIL_PREFIX}:configuration:timezone:custom`), backButton())
  ];
}

async function startTimezonePicker(interaction: ButtonInteraction) {
  const current = await getAdminTimezone(interaction.guildId ?? "", interaction.user.id);
  const currentText = current ? `\n\nCurrent timezone: **${current}**` : "\n\nNo timezone is saved yet.";
  await interaction.update({ embeds: [new EmbedBuilder().setTitle("🌎 MY TIMEZONE").setDescription(`Choose the timezone you use when entering event and giveaway times.${currentText}\n\nOnce saved, you will enter normal local times and the bot will handle UTC conversion automatically.`)], components: timezonePickerComponents() });
}

async function startCustomTimezoneModal(interaction: ButtonInteraction) {
  await interaction.showModal(buildCustomTimezoneModal(interaction.user.id));
}

async function showBountyStatPicker(interaction: ModalSubmitInteraction | StringSelectMenuInteraction, userId: string) {
  const draft = bountyDrafts.get(userId); if (!draft) return; const rows: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
  for (let index = 0; index < 4; index += 1) { const menu = new StringSelectMenuBuilder().setCustomId(`${COUNCIL_PREFIX}:bounty:stat:${index}`).setPlaceholder(`${draft.dinos[index]} — choose target stat`).setMinValues(1).setMaxValues(1).addOptions(BOUNTY_STATS.map(stat => ({ label: stat, value: stat, default: draft.stats[index] === stat }))); rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)); }
  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(button("🎲 Randomize All & Post", `${COUNCIL_PREFIX}:bounty:randomize`, ButtonStyle.Secondary), button("📜 Post Bounty", `${COUNCIL_PREFIX}:bounty:post`, ButtonStyle.Success));
  await updateCouncilPanel(interaction, { content: "🜁 **The Hunt must be inscribed.** Choose the stat for each creature below. The locked stat range is **40–50**. You may also randomize all four targets.", components: [...rows, buttons], embeds: [] });
}

async function postBounty(interaction: ButtonInteraction, userId: string) {
  const draft = bountyDrafts.get(userId); if (!draft) { await interaction.update({ content: "❌ That bounty draft has expired. Start the bounty again.", embeds: [], components: [backButtonRow()] }); return; }
  const channel = await interaction.client.channels.fetch(draft.channelId).catch(() => null);
  if (!channel || !channel.isSendable()) { await interaction.update({ content: "❌ The selected bounty channel cannot receive messages.", embeds: [], components: [backButtonRow()] }); return; }
  const record = await bountyStore.create({ guildId: draft.guildId, channelId: draft.channelId, tagRoleId: draft.roleId, dinos: draft.dinos, stats: draft.stats, bonus: draft.bonus });
  const attachment = new AttachmentBuilder(bountyWeeklyImage, { name: "bounty.png" }); const targets = draft.dinos.map((dino, index) => `• **${dino}** — **${draft.stats[index]}** ▸ 40–50`).join("\n");
  const ritual = ["**🜁 THE RITUAL OF THE HUNT**", "", "Every offering must satisfy the ancient rules of the Hunt:", "• Creature must spawn at the **server’s max wild level**", "• **Perfect taming effectiveness** is required", "• Final tame level must fall within the **perfect-tame range (202–224)**", "• Screenshot the stat page showing the final level", "• Cryopod the creature before submission", "• Open a **#🎫➖bounty-turn-in-ticket** and present your offering to an admin", "", "**⚔️ TARGETS OF THE WEEK**", targets, "", draft.bonus ? `⚡ **Bonus Bounty:** ${draft.bonus}` : "", "", `🜁 **Summoned Order:** <@&${draft.roleId}>`, "", "The stat target is **40–50** for every offering. Read the ritual carefully before you begin your hunt."].filter(Boolean).join("\n");
  const embed = new EmbedBuilder().setColor("#2b2d31").setImage("attachment://bounty.png").setTitle("🜁 THE WEEKLY HUNT 🜁").setDescription(ritual);
  const message = await channel.send({ embeds: [embed], files: [attachment], allowedMentions: { roles: [draft.roleId] } }); await bountyStore.setMessageId(record.id, message.id); bountyDrafts.delete(userId);
  await interaction.update({ content: `✅ The Weekly Hunt has been inscribed and posted in <#${draft.channelId}>.`, components: [backButtonRow()], embeds: [] });
}
async function randomizeAndPostBounty(interaction: ButtonInteraction, userId: string) { const draft = bountyDrafts.get(userId); if (!draft) { await interaction.update({ content: "❌ That bounty draft has expired. Start the bounty again.", embeds: [], components: [backButtonRow()] }); return; } draft.stats = draft.dinos.map(() => BOUNTY_STATS[Math.floor(Math.random() * BOUNTY_STATS.length)]); await postBounty(interaction, userId); }
async function startSigilAssignment(interaction: ButtonInteraction) { const menu = new UserSelectMenuBuilder().setCustomId(`${COUNCIL_PREFIX}:sigil:user`).setPlaceholder("Select a player").setMinValues(1).setMaxValues(1); await interaction.update({ content: "💎 Select the player whose Sigils you want to adjust.", embeds: [], components: [new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(menu), new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] }); }
async function startSigilBalanceLookup(interaction: ButtonInteraction) { const menu = new UserSelectMenuBuilder().setCustomId(`${COUNCIL_PREFIX}:sigil:balance:user`).setPlaceholder("Select a player").setMinValues(1).setMaxValues(1); await interaction.update({ content: "👁️ Select a player to view their current Sigil balance.", embeds: [], components: [new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(menu), new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] }); }

async function openSigilBalance(interaction: UserSelectMenuInteraction) { const userId = interaction.values[0]; const balance = await sigilStore.getUser(interaction.guildId!, userId); const member = await interaction.guild?.members.fetch(userId).catch(() => null); const embed = new EmbedBuilder().setColor(0xD4AF37).setTitle("💠 PLAYER SIGIL BALANCE").setDescription(`${member?.toString() ?? "<@"+userId+">"} currently holds **${balance.balance} Sigils**.`); await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral }); }

async function openSigilAdjustment(interaction: UserSelectMenuInteraction) { const userId = interaction.values[0]; const modal = new ModalBuilder().setCustomId(`${COUNCIL_PREFIX}:sigil:modal:${userId}`).setTitle("Adjust Player Sigils"); modal.addComponents(inputRow("amount", "Sigil amount", "25 to award, -25 to remove", TextInputStyle.Short), inputRow("reason", "Reason", "Event reward, correction, etc.", TextInputStyle.Paragraph)); await interaction.showModal(modal); }
async function startEventEndPicker(interaction: ButtonInteraction) {
  const events = await getUpcomingEvents(interaction.guildId ?? "", 25);
  if (!events.length) {
    await interaction.update({ embeds: [new EmbedBuilder().setTitle("🛑 End Official Event").setDescription("There are no active upcoming official events to end.")], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Back to Events", COUNCIL_PREFIX + ":events", ButtonStyle.Secondary))] });
    return;
  }
  const menu = new StringSelectMenuBuilder().setCustomId(COUNCIL_PREFIX + ":events:end:select").setPlaceholder("Choose the official event to end");
  menu.addOptions(events.map(event => ({ label: event.title.slice(0, 100), value: event.id, description: new Date(event.startAtUnix * 1000).toLocaleString("en-US", { timeZone: event.timezone, dateStyle: "medium", timeStyle: "short" }).slice(0, 100) })));
  await interaction.update({ embeds: [new EmbedBuilder().setTitle("🛑 End Official Event").setDescription("Choose the active event to end. Its announcement will be marked ENDED and its RSVP controls removed.")], components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu), new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Back to Events", COUNCIL_PREFIX + ":events", ButtonStyle.Secondary))] });
}

async function endOfficialEvent(interaction: StringSelectMenuInteraction, eventId: string) {
  const current = await getEventById(eventId);
  if (!current || current.guildId !== interaction.guildId) {
    await showEvents(interaction, "❌ That event could not be found.");
    return;
  }
  const ended = await endEvent(eventId);
  if (!ended) {
    await showEvents(interaction, "❌ That event could not be ended.");
    return;
  }
  if (ended.messageId) {
    const channel = await interaction.client.channels.fetch(ended.channelId).catch(() => null);
    if (channel && channel.isTextBased() && "messages" in channel) {
      const message = await channel.messages.fetch(ended.messageId).catch(() => null);
      if (message) await message.edit({ embeds: [buildEventEmbed(ended).setTitle(`🛑 ${ended.title} — ENDED`)], components: [] }).catch(error => console.error("Could not update ended event announcement:", error));
    }
  }
  await showEvents(interaction, `🛑 **${ended.title}** has been ended. Its original announcement was updated and RSVP controls removed.`);
}

async function startEventEditPicker(interaction: ButtonInteraction) {
  const events = await getUpcomingEvents(interaction.guildId ?? "", 25);
  if (!events.length) { await interaction.update({ embeds: [new EmbedBuilder().setTitle("✏️ Edit Official Event").setDescription("There are no upcoming official events to edit.")], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Back to Events", COUNCIL_PREFIX + ":events", ButtonStyle.Secondary))] }); return; }
  const menu = new StringSelectMenuBuilder().setCustomId(COUNCIL_PREFIX + ":events:edit:select").setPlaceholder("Choose an official event to edit");
  menu.addOptions(events.map(event => ({ label: event.title.slice(0, 100), value: event.id, description: new Date(event.startAtUnix * 1000).toLocaleString("en-US", { timeZone: event.timezone, dateStyle: "medium", timeStyle: "short" }).slice(0, 100) })));
  await interaction.update({ embeds: [new EmbedBuilder().setTitle("✏️ Edit Official Event").setDescription("Choose the published event you want to update. The existing announcement and RSVP list will be kept.")], components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu), new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Back to Events", COUNCIL_PREFIX + ":events", ButtonStyle.Secondary))] });
}
async function startEventEditModal(interaction: StringSelectMenuInteraction, eventId: string) {
  const event = await getEventById(eventId);
  if (!event || event.guildId !== interaction.guildId || event.startAtUnix <= Math.floor(Date.now() / 1000)) { await interaction.update({ embeds: [new EmbedBuilder().setTitle("✏️ Edit Official Event").setDescription("❌ That event is no longer available to edit.")], components: [backButtonRow()] }); return; }
  const time = new Intl.DateTimeFormat("en-US", { timeZone: event.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date(event.startAtUnix * 1000));
  const modal = new ModalBuilder().setCustomId(COUNCIL_PREFIX + ":event:edit:modal:" + event.id).setTitle("Edit WoA Event");
  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("title").setLabel("Event title").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100).setValue(event.title)),
    new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("time").setLabel("Start time (" + event.timezone + ")").setStyle(TextInputStyle.Short).setRequired(true).setPlaceholder("e.g. 11/14/2026, 07:00 PM").setValue(time)),
    new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("description").setLabel("Description").setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(4000).setValue(event.description)),
    new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("notes").setLabel("Notes (optional)").setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1000).setValue(event.notes ?? ""))
  );
  await interaction.showModal(modal);
}
async function startEventModal(interaction: ButtonInteraction) {
  const timezone = await getAdminTimezone(interaction.guildId ?? "", interaction.user.id);
  if (!timezone) {
    await interaction.update({ embeds: [new EmbedBuilder().setTitle("🌎 MY TIMEZONE").setDescription("Before creating scheduled events, choose the timezone you use for entering times. You only need to do this once.")], components: timezonePickerComponents() });
    return;
  }
  const menu = postingChannelMenu("event"); await interaction.update({ content: "📍 Choose the channel where the event announcement should be posted.", embeds: [], components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(menu), new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] });
}
async function handleEventNoRole(interaction: ButtonInteraction) { const draft = postingDrafts.get(interaction.user.id); if (!draft || draft.kind !== "event") { await interaction.update({ content: "❌ That event setup expired. Start the event again.", embeds: [], components: [backButtonRow()] }); return; } draft.roleId = null; await interaction.showModal(buildEventModal(interaction.user.id)); }
async function startRaffleModal(interaction: ButtonInteraction) {
  const timezone = await getAdminTimezone(interaction.guildId ?? "", interaction.user.id);
  if (!timezone) {
    await interaction.update({ embeds: [new EmbedBuilder().setTitle("🌎 MY TIMEZONE").setDescription("Before creating scheduled giveaways, choose the timezone you use for entering times. You only need to do this once.")], components: timezonePickerComponents() });
    return;
  }
  const menu = postingChannelMenu("raffle"); await interaction.update({ content: "📍 Choose the channel where the giveaway should be posted.", embeds: [], components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(menu), new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] });
}
async function startRaffleEndPicker(interaction: ButtonInteraction) { const raffles = (await raffleStore.all()).filter(raffle => raffle.guildId === interaction.guildId && !raffle.ended && raffle.endsAt > Date.now()).slice(0, 25); if (!raffles.length) { await interaction.update({ content: "❌ There are no active giveaways to end." }); return; } const menu = new StringSelectMenuBuilder().setCustomId(`${COUNCIL_PREFIX}:raffle:end:select`).setPlaceholder("Choose the active giveaway to end"); menu.addOptions(raffles.map(raffle => ({ label: (raffle.name || "WoA Community Giveaway").slice(0, 100), value: raffle.id, description: `Prize: ${raffle.prize}`.slice(0, 100) }))); await interaction.update({ content: "🔮 **End a Giveaway**\nChoose the active ritual you want to conclude. The winner will be chosen from the entries.", embeds: [], components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu), new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] }); }
async function endRaffleForCouncil(interaction: StringSelectMenuInteraction, raffleId: string) {
  const raffle = await raffleStore.getById(raffleId); if (!raffle || raffle.guildId !== interaction.guildId || raffle.ended || raffle.endsAt <= Date.now()) { await interaction.update({ content: "❌ That giveaway is no longer active.", components: [backButtonRow()], embeds: [] }); return; }
  const entries = raffle.entries ?? []; const winnerId = raffle.winnerId ?? (entries.length ? entries[Math.floor(Math.random() * entries.length)] : null); if (winnerId) { raffle.winnerId = winnerId; await raffleStore.save(raffle); }
  try {
    const announcementChannel = await interaction.client.channels.fetch(raffle.channelId); if (!announcementChannel || !("send" in announcementChannel) || typeof announcementChannel.send !== "function") throw new Error("Raffle announcement channel is unavailable.");
    const grandEmbed = new EmbedBuilder().setColor(0xFF4500).setTitle("✨ A Champion Has Been Chosen ✨").setDescription(winnerId ? "The sigils have chosen their champion." : "The ritual concludes with no champion.").addFields({ name: "👑 Winner", value: winnerId ? `<@${winnerId}>` : "No entries", inline: false }, { name: "🎁 Prize", value: `**${raffle.prize}**`, inline: false }, { name: "💠 Entries", value: `${entries.length}`, inline: true }).setFooter({ text: "Wizards of Ark • Ascension Complete" }).setTimestamp();
    const attachment = new AttachmentBuilder("./assets/woa_winner_bg.png", { name: "woa_winner_bg.png" }); await announcementChannel.send({ embeds: [grandEmbed], files: [attachment], allowedMentions: { users: winnerId ? [winnerId] : [] } });
    if (raffle.messageId && "messages" in announcementChannel) { const message = await announcementChannel.messages.fetch(raffle.messageId).catch(() => null); if (message) await message.edit({ components: [] }).catch(() => undefined); }
    await raffleStore.end(raffle.id, winnerId); await interaction.update({ content: winnerId ? `🔮 Giveaway ended. Winner: <@${winnerId}>` : "🔮 Giveaway ended with no entries.", components: [backButtonRow()], embeds: [] });
  } catch (error) { console.error("Council raffle end failed:", error); await interaction.update({ content: "❌ The giveaway could not be safely concluded. It remains active for a retry.", components: [backButtonRow()], embeds: [] }); }
}
async function startBountyModal(interaction: ButtonInteraction) { const menu = postingChannelMenu("bounty"); await interaction.update({ content: "📍 Choose the channel where the Weekly Hunt should be posted.", embeds: [], components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(menu), new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] }); }
function inputRow(id: string, label: string, placeholder: string, style: TextInputStyle, required = true) { return new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(placeholder).setStyle(style).setRequired(required)); }
async function showEconomy(interaction: ButtonInteraction) { const users = await discordDirectoryService.listMembers(interaction.guildId ?? ""); const active = users.filter(user => user.joinedAt).length; await interaction.update({ embeds: [new EmbedBuilder().setTitle("💎 Economy").setDescription(`Active member records: **${active}**\n\nUse the control below to assign or remove Sigils.`)], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("💎 Assign / Remove Sigils", `${COUNCIL_PREFIX}:economy:assign`), button("👁️ View Player Balance", `${COUNCIL_PREFIX}:economy:balance`)), backButtonRow()] }); }

async function showDeliveryTracking(interaction: ButtonInteraction) {
 const records=(await raffleStore.all()).filter(r=>r.guildId===interaction.guildId && r.hostId && r.winnerId);
 const lines=records.slice(0,15).map(r=>`**${r.name}** — ${r.prize}\nHost: <@${r.hostId}> • Winner: <@${r.winnerId}>\nStatus: **${r.deliveryStatus==="awaiting_host"?"Awaiting host":r.deliveryStatus==="awaiting_winner"?"Awaiting winner":r.deliveryStatus==="completed"?"Completed":r.deliveryStatus==="disputed"?"DISPUTED":"Not started"}**${r.hostDeliveryConfirmedAt?" • Host: <t:"+Math.floor(r.hostDeliveryConfirmedAt.getTime()/1000)+":f>":""}${r.winnerReceiptConfirmedAt?" • Winner: <t:"+Math.floor(r.winnerReceiptConfirmedAt.getTime()/1000)+":f>":""}${r.deliveryDisputeNote?"\n⚠️ **Report:** "+r.deliveryDisputeNote:""}`);
 await updateCouncilPanel(interaction,{embeds:[new EmbedBuilder().setTitle("📦 PLAYER GIVEAWAY DELIVERY TRACKING").setDescription(lines.join("\n\n").slice(0,4000)||"No player-hosted giveaway winners to track.")],components:[new ActionRowBuilder<ButtonBuilder>().addComponents(button("🔄 Refresh",COUNCIL_PREFIX+":raffles:delivery",ButtonStyle.Secondary),button("◀ Raffles",COUNCIL_PREFIX+":raffles",ButtonStyle.Secondary)),backButtonRow()]});
}

async function showRaffles(interaction: ButtonInteraction | ModalSubmitInteraction) { const raffles = (await raffleStore.all()).filter(raffle => raffle.guildId === interaction.guildId && !raffle.ended && raffle.endsAt > Date.now()); const description = raffles.length ? raffles.slice(0, 10).map(raffle => `🎟️ **${raffle.name}** — ${raffle.prize}\nEnds <t:${Math.floor(raffle.endsAt / 1000)}:R> • **${raffle.entries.length} entries**`).join("\n\n") : "No active community giveaways."; await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("🎟️ Raffles").setDescription(description)], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("✨ Start Giveaway", `${COUNCIL_PREFIX}:raffles:start`), button("🛑 End Giveaway", `${COUNCIL_PREFIX}:raffles:end`, ButtonStyle.Danger)), new ActionRowBuilder<ButtonBuilder>().addComponents(button("🕒 Review Player Giveaways", `${COUNCIL_PREFIX}:community-raffles:review`, ButtonStyle.Secondary), button("📦 Prize Delivery Tracking", `${COUNCIL_PREFIX}:raffles:delivery`, ButtonStyle.Secondary)), backButtonRow()] }); }
async function showRepostActiveEvents(interaction: ButtonInteraction) {
  const guildId = interaction.guildId ?? "";
  const [official, community] = await Promise.all([
    getUpcomingEvents(guildId, 100),
    listApprovedCommunityEvents(guildId, 100)
  ]);
  const now = Math.floor(Date.now() / 1000);
  const options = [
    ...official.filter(event => event.startAtUnix > now).map(event => ({
      label: `🏆 ${event.title}`.slice(0, 100),
      value: `official:${event.id}`,
      description: `Official • ${new Date(event.startAtUnix * 1000).toLocaleString("en-US", { timeZone: event.timezone, dateStyle: "medium", timeStyle: "short" })}`.slice(0, 100)
    })),
    ...community.filter(event => event.startAtUnix > now).map(event => ({
      label: `🌿 ${event.title}`.slice(0, 100),
      value: `community:${event.id}`,
      description: `Community • ${new Date(event.startAtUnix * 1000).toLocaleString("en-US", { timeZone: event.timezone, dateStyle: "medium", timeStyle: "short" })}`.slice(0, 100)
    }))
  ].slice(0, 25);
  if (!options.length) {
    await interaction.update({
      embeds: [new EmbedBuilder().setColor(0x7B2CBF).setTitle("📣 REPOST ONE EVENT")
        .setDescription("There are no active upcoming official or approved community events available to repost.")],
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Back to Events", `${COUNCIL_PREFIX}:events`, ButtonStyle.Secondary))]
    });
    return;
  }
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`${COUNCIL_PREFIX}:events:repost:select`)
    .setPlaceholder("Choose the one event you want to repost")
    .setMinValues(1).setMaxValues(1)
    .addOptions(options);
  await interaction.update({
    embeds: [new EmbedBuilder().setColor(0x7B2CBF).setTitle("📣 REPOST ONE EVENT")
      .setDescription("Choose **one** active event to repost. You will then choose the announcement channel and an optional notification role. The original event and its RSVP list will remain untouched.")],
    components: [
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
      new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Back to Events", `${COUNCIL_PREFIX}:events`, ButtonStyle.Secondary))
    ]
  });
}

async function validateRepostEvent(guildId: string, kind: "official" | "community", eventId: string) {
  const now = Math.floor(Date.now() / 1000);
  if (kind === "official") {
    const event = await getEventById(eventId);
    return event && event.guildId === guildId && event.startAtUnix > now && !event.notes?.startsWith("[ENDED]") ? event : undefined;
  }
  const event = await getCommunityEvent(eventId);
  return event && event.guildId === guildId && event.status === "approved" && event.startAtUnix > now ? event : undefined;
}

async function completeSingleEventRepost(interaction: ButtonInteraction | RoleSelectMenuInteraction, roleId: string | null) {
  const draft = repostDrafts.get(interaction.user.id);
  if (!draft) {
    await interaction.update({ content: "❌ That repost setup expired. Choose the event again.", embeds: [], components: [backButtonRow()] });
    return;
  }
  const active = await validateRepostEvent(interaction.guildId ?? "", draft.kind, draft.eventId);
  if (!active) {
    repostDrafts.delete(interaction.user.id);
    await interaction.update({ content: "❌ That event is no longer active or available to repost. Nothing was posted.", embeds: [], components: [backButtonRow()] });
    return;
  }
  const channel = await interaction.client.channels.fetch(draft.channelId).catch(() => null);
  if (!channel || !channel.isSendable() || !("guildId" in channel) || channel.guildId !== interaction.guildId) {
    repostDrafts.delete(interaction.user.id);
    await interaction.update({ content: "❌ The selected destination is no longer available. Nothing was posted.", embeds: [], components: [backButtonRow()] });
    return;
  }
  try {
    let postedTitle = active.title;
    if (draft.kind === "official") {
      const officialEvent = await getEventById(draft.eventId);
      if (!officialEvent || officialEvent.guildId !== interaction.guildId || officialEvent.startAtUnix <= Math.floor(Date.now() / 1000) || officialEvent.notes?.startsWith("[ENDED]")) {
        throw new Error("The official event is no longer active.");
      }
      postedTitle = officialEvent.title;
      const announcement = await channel.send({
        // Discord only triggers role notifications from message content.
        // The mention is removed immediately after dispatch so it is only
        // visibly displayed in the embed.
        content: roleId ? `<@&${roleId}>` : undefined,
        embeds: [roleId ? buildEventEmbed(officialEvent).addFields({ name: "🔔 Notification", value: `<@&${roleId}>`, inline: true }) : buildEventEmbed(officialEvent)],
        components: [buildEventRsvpButtons(officialEvent.id)],
        allowedMentions: { parse: [], roles: roleId ? [roleId] : [] }
      });
      if (roleId) await announcement.edit({ content: null, allowedMentions: { parse: [], roles: [] } });
    } else {
      const communityEvent = await getCommunityEvent(draft.eventId);
      if (!communityEvent || communityEvent.guildId !== interaction.guildId || communityEvent.status !== "approved" || communityEvent.startAtUnix <= Math.floor(Date.now() / 1000)) {
        throw new Error("The community event is no longer active.");
      }
      postedTitle = communityEvent.title;
      const goingUsers = Object.entries(communityEvent.rsvps).filter(([, state]) => state === "going").map(([id]) => id);
      const waitlistUsers = Object.entries(communityEvent.rsvps).filter(([, state]) => state === "waitlist").map(([id]) => id);
      const attendeeList = (ids: string[]) => ids.length ? ids.slice(0, 15).map(id => `<@${id}>`).join(", ") + (ids.length > 15 ? ` +${ids.length - 15} more` : "") : "No one yet";
      const embed = new EmbedBuilder().setColor(0x7B2CBF)
        .setAuthor({ name: "✦ THE WIZARDS OF ARK • COMMUNITY GATHERING" })
        .setTitle(`🌿 ${communityEvent.title}`)
        .setDescription([`🗺️ **Map / Location:** ${communityEvent.mapLocation}`, `🏷️ **Category:** ${communityEvent.category}`, `🗓️ **Start:** <t:${communityEvent.startAtUnix}:F>`, communityEvent.description].join("\n\n"))
        .addFields(
          { name: "⏳ Countdown", value: `<t:${communityEvent.startAtUnix}:R>`, inline: true },
          { name: "🧙 Hosted By", value: `<@${communityEvent.creatorId}>`, inline: true },
          { name: "🔔 Notification", value: roleId ? `<@&${roleId}>` : "No role ping", inline: true },
          { name: "👥 Player Limit", value: communityEvent.capacity ? String(communityEvent.capacity) : "Unlimited", inline: true },
          { name: `🟢 Going (${goingUsers.length}${communityEvent.capacity ? `/${communityEvent.capacity}` : ""})`, value: attendeeList(goingUsers), inline: false },
          { name: `🕒 Waitlist (${waitlistUsers.length})`, value: attendeeList(waitlistUsers), inline: false }
        )
        .setFooter({ text: "The Wizards of Ark • Community Event • RSVP below" });
      const announcement = await channel.send({
        content: roleId ? `<@&${roleId}>` : undefined,
        embeds: [embed],
        components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("🌿 RSVP / Leave Event", `woa:realm:community:announcement-rsvp:${communityEvent.id}`, ButtonStyle.Success))],
        allowedMentions: { parse: [], roles: roleId ? [roleId] : [], users: [communityEvent.creatorId] }
      });
      if (roleId) await announcement.edit({ content: null, allowedMentions: { parse: [], roles: [] } });
    }
    repostDrafts.delete(interaction.user.id);
    await interaction.update({
      embeds: [new EmbedBuilder().setColor(0x7B2CBF).setTitle("📣 EVENT REPOSTED")
        .setDescription(`Successfully reposted **${postedTitle}** in <#${draft.channelId}>.${roleId ? `\n\n🔔 Notification sent to <@&${roleId}>.` : "\n\nNo role was pinged."}\n\nThe original event, announcement, and RSVP records were not changed.`)],
      components: [backButtonRow()],
      content: null,
      allowedMentions: { parse: [], roles: [] }
    });
  } catch (error) {
    console.error("Single event repost failed:", error);
    repostDrafts.delete(interaction.user.id);
    await interaction.update({
      content: `❌ **${active.title}** could not be reposted. No original event data was changed. ${error instanceof Error ? error.message : ""}`,
      embeds: [],
      components: [backButtonRow()]
    });
  }
}
async function showEvents(interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction, notice?: string) {
  const events = await getUpcomingEvents(interaction.guildId ?? "", 10);
  const pending = await listPendingCommunityEvents(interaction.guildId ?? "", 3);
  const normalDescription = events.length ? events.slice(0, 8).map(event => "🏆 **" + event.title + "** — <t:" + event.startAtUnix + ":F> • 🌎 " + event.timezone + "\n" + event.description + "\nRSVP: " + getEventRsvpSummary(event).going + (event.notes ? "\n📝 " + event.notes : "")).join("\n\n") : "No upcoming official events.";
  const pendingDescription = pending.length ? pending.map(event => "🕒 **" + event.title + "** — submitted by <@" + event.creatorId + ">\n🗺️ " + event.mapLocation + " • " + event.category + "\n🗓️ <t:" + event.startAtUnix + ":F> • 🌎 " + event.timezone + "\n" + event.description).join("\n\n") : "No community submissions are awaiting review.";
  // Keep the review queue first so a long official-event list can never truncate it out of the embed.
  const officialSection = "**Official WoA events**\n" + normalDescription;
  const reviewSection = "**🌿 Pending community submissions**\n" + pendingDescription;
  const noticeSection = notice ? notice + "\n\n" : "";
  const reviewBudget = Math.max(300, 4000 - noticeSection.length - reviewSection.length - 4);
  const safeOfficialSection = officialSection.length > reviewBudget
    ? officialSection.slice(0, Math.max(0, reviewBudget - 20)) + "\n…more official events omitted"
    : officialSection;
  const embed = new EmbedBuilder().setColor(0x7B2CBF).setTitle("🏆 Events & Community Review")
    .setDescription(noticeSection + reviewSection + "\n\n" + safeOfficialSection);
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  // Keep the primary event controls together, and give repost its own clearly
  // visible row so it is never squeezed out of the main Events menu.
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    button("✨ Start Event", COUNCIL_PREFIX + ":events:start", ButtonStyle.Success),
    button("🛑 End Event", COUNCIL_PREFIX + ":events:end", ButtonStyle.Danger),
    button("🌿 Review Submissions", COUNCIL_PREFIX + ":community:review", ButtonStyle.Secondary),
    button("◀ Back to Council", COUNCIL_PREFIX + ":home", ButtonStyle.Secondary)
  ));
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    button("📣 Repost Active Events", COUNCIL_PREFIX + ":events:repost", ButtonStyle.Primary),
    button("✏️ Edit an Official Event", COUNCIL_PREFIX + ":events:edit", ButtonStyle.Secondary)
  ));
  for (const event of pending) {
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      button("✅ Approve", COUNCIL_PREFIX + ":community:approve:" + event.id, ButtonStyle.Success),
      button("📝 Request Changes", COUNCIL_PREFIX + ":community:changes:" + event.id, ButtonStyle.Secondary),
      button("❌ Reject", COUNCIL_PREFIX + ":community:reject:" + event.id, ButtonStyle.Danger)
    ));
  }

  await updateCouncilPanel(interaction, { embeds: [embed], components: rows });
}

async function showCommunityReview(interaction: ButtonInteraction) {
  const pending = await listPendingCommunityEvents(interaction.guildId ?? "", 3);
  const embed = new EmbedBuilder().setColor(0x7B2CBF).setTitle("🌿 Community Event Review")
    .setDescription(pending.length ? "Review community-submitted events below. Approved events will appear in the public Realm Events list." : "There are no community submissions awaiting review. New submissions from `/realm` will appear here automatically.");
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (const event of pending) {
    embed.addFields({ name: "🕒 " + event.title, value: "Submitted by <@" + event.creatorId + ">\n🗺️ " + event.mapLocation + " • " + event.category + "\n🗓️ <t:" + event.startAtUnix + ":F> • 🌎 " + event.timezone + "\n" + event.description.slice(0, 700), inline: false });
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      button("✅ Approve", COUNCIL_PREFIX + ":community:approve:" + event.id, ButtonStyle.Success),
      button("📝 Request Changes", COUNCIL_PREFIX + ":community:changes:" + event.id, ButtonStyle.Secondary),
      button("❌ Reject", COUNCIL_PREFIX + ":community:reject:" + event.id, ButtonStyle.Danger)
    ));
  }
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("🔄 Refresh Review", COUNCIL_PREFIX + ":community:review", ButtonStyle.Secondary), button("◀ Back to Events", COUNCIL_PREFIX + ":events", ButtonStyle.Secondary), backButton()));
  await interaction.update({ embeds: [embed], components: rows });
}

async function showRuneBoundApprovalReview(interaction: ButtonInteraction, notice?: string) {
  const pending = await listPendingRuneBoundApprovals(interaction.guildId ?? "", 4);
  const embed = new EmbedBuilder().setColor(0x7B2CBF).setTitle("🧮 RUNEBOUND • MUTATION PRICE APPROVALS").setDescription([notice, pending.length ? "Review each 102+ mutation request. The known subtotal includes tier, variant, base-stat and other fees. Enter the final minimum sale price after deciding the mutation surcharge." : "No RuneBound mutation pricing requests are waiting for Council review."].filter(Boolean).join("\n\n"));
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (const item of pending) {
    const baseStats = Array.isArray(item.baseStats) ? item.baseStats.join(" / ") : "Unavailable";
    const mutationStats = Array.isArray(item.mutationStats) ? item.mutationStats.join(" / ") : "Unavailable";
    embed.addFields({ name: "🕒 " + item.creatureName + " • " + item.mutationPoints + " mutation points", value: "Submitted by <@" + item.creatorId + ">\nTier: **" + item.tierLabel + "** • Variant: **" + (item.tek ? "Tek" : "Standard") + "**\nBase stats (H / S / O / F / W / M): " + baseStats + "\nMutation stats (H / S / O / F / W / M): " + mutationStats + "\nOther fees: **" + item.otherFees.toLocaleString("en-GB") + "** • Known subtotal: **" + item.baseSubtotal.toLocaleString("en-GB") + "**\nSubmitted <t:" + Math.floor(item.createdAt.getTime() / 1000) + ":R>", inline: false });
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("💠 Set Approved Price", COUNCIL_PREFIX + ":runebound:approve:" + item.id, ButtonStyle.Success), button("❌ Reject", COUNCIL_PREFIX + ":runebound:reject:" + item.id, ButtonStyle.Danger)));
  }
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("🔄 Refresh", COUNCIL_PREFIX + ":runebound:review", ButtonStyle.Secondary), backButton()));
  await interaction.update({ embeds: [embed], components: rows });
}
async function showCommunityRaffleReview(interaction: ButtonInteraction | ModalSubmitInteraction, notice?: string) {
  const pending = await listPendingCommunityRaffles(interaction.guildId ?? "", 4);
  const embed = new EmbedBuilder().setColor(0x7B2CBF).setTitle("🎁 PLAYER GIVEAWAY REVIEW").setDescription([notice, pending.length ? "Review player-hosted giveaways. Approval creates a standard WoA raffle with the existing entry buttons and one winner." : "No player giveaway submissions are waiting for review."].filter(Boolean).join("\n\n"));
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (const item of pending) {
    embed.addFields({ name: "🕒 " + item.name, value: "Hosted by <@" + item.creatorId + ">\n🎁 " + item.prize + "\n⏳ Ends <t:" + Math.floor(Number(item.endsAt) / 1000) + ":F>", inline: false });
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("✅ Approve", COUNCIL_PREFIX + ":community-raffles:approve:" + item.id, ButtonStyle.Success), button("📝 Request Changes", COUNCIL_PREFIX + ":community-raffles:changes:" + item.id, ButtonStyle.Secondary), button("❌ Reject", COUNCIL_PREFIX + ":community-raffles:reject:" + item.id, ButtonStyle.Danger)));
  }
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("🔄 Refresh", COUNCIL_PREFIX + ":community-raffles:review", ButtonStyle.Secondary), button("◀ Raffles", COUNCIL_PREFIX + ":raffles", ButtonStyle.Secondary), backButton()));
  await updateCouncilPanel(interaction, { embeds: [embed], components: rows });
}
async function completeCommunityRaffleApproval(interaction: ButtonInteraction | RoleSelectMenuInteraction, raffleId: string, roleId: string | null) {
  const draft = communityRaffleApprovalDrafts.get(interaction.user.id);
  if (!draft || draft.raffleId !== raffleId) { await interaction.update({ content: "❌ That approval setup expired. Reopen the submission and choose a channel.", embeds: [], components: [backButtonRow()] }); return; }
  const channel = await interaction.client.channels.fetch(draft.channelId).catch(() => null);
  if (!channel || !channel.isSendable() || !("guildId" in channel) || channel.guildId !== interaction.guildId) { await interaction.update({ content: "❌ The selected channel is unavailable or the bot cannot post there.", embeds: [], components: [backButtonRow()] }); return; }
  const approved = await approveCommunityRaffle(raffleId, interaction.guildId ?? "", interaction.user.id, draft.channelId, roleId);
  communityRaffleApprovalDrafts.delete(interaction.user.id);
  if (!approved) { await interaction.update({ content: "❌ That submission was already reviewed, or hosts cannot approve their own giveaways.", embeds: [], components: [backButtonRow()] }); return; }
  const raffle = await raffleStore.getById(approved.id);
  if (!raffle) { await interaction.update({ content: "❌ The approved raffle record could not be loaded.", embeds: [], components: [backButtonRow()] }); return; }
  try {
    const notification = new EmbedBuilder().setTitle("🔮 THE RITUAL BEGINS").setDescription("A WoA community giveaway has begun.\n\n⟐ **Name:** " + raffle.name + "\n⟐ **Hosted by:** <@" + raffle.hostId + ">\n⟐ **Notification:** " + (roleId ? "<@&" + roleId + ">" : "No role selected") + "\n🎁 **Offering:** " + raffle.prize).setColor(0x35105C);
    const announcement = await channel.send({ content: roleId ? "<@&" + roleId + ">" : undefined, embeds: [notification], allowedMentions: { parse: [], roles: roleId ? [roleId] : [], users: [] } });
    if (roleId) await announcement.edit({ content: null, allowedMentions: { parse: [], roles: [] } });
    const message = await channel.send({ embeds: [buildActiveRaffleEmbed(raffle)], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("🔮 Join Giveaway", "bindSoul"), button("⚫ Leave Giveaway", "unbindSoul", ButtonStyle.Secondary))], files: ["./assets/woa_ritual_bg.png"] });
    await raffleStore.setMessageId(raffle.id, message.id);
    await interaction.update({ content: "✅ **" + raffle.name + "** approved and published in <#" + draft.channelId + ">." + (roleId ? " The selected role <@&" + roleId + "> was notified." : " No role was tagged.") + " The host cannot enter their own giveaway.", embeds: [], components: [backButtonRow()], allowedMentions: { parse: [], roles: [] } });
  } catch (error) {
    console.error("Could not publish approved player giveaway:", error);
    await interaction.update({ content: "⚠️ The giveaway was approved and its raffle record was created, but Discord could not publish the announcement. Check the bot's channel permissions.", embeds: [], components: [backButtonRow()] });
  }
}
async function showAdminAccess(interaction: ButtonInteraction | StringSelectMenuInteraction) {
  const guild = interaction.guild;
  if (!guild) { await interaction.reply({ content: "This panel is only available inside the server.", flags: MessageFlags.Ephemeral }); return; }
  // Acknowledge the component immediately so a full member fetch cannot
  // exceed Discord's interaction response deadline.
  await interaction.deferUpdate();
  const highWizardsRole = guild.roles.cache.get("1459963312895955064") ?? guild.roles.cache.find(role => role.name.toLowerCase() === "high wizards");
  const members = await guild.members.fetch();
  const list = highWizardsRole
    ? [...members.values()].filter(member => !member.user.bot && member.roles.cache.has(highWizardsRole.id)).sort((a, b) => a.displayName.localeCompare(b.displayName))
    : [];
  const lines = list.slice(0, 25).map(member => "• " + member.toString() + " — High Wizards");
  const embed = new EmbedBuilder().setColor(0x7B2CBF).setTitle("🛡️ HIGH WIZARDS DIRECTORY").setDescription(highWizardsRole
    ? "**" + list.length + " active members** currently hold the **High Wizards** role.\n\n" + (lines.join("\n") || "No members currently hold the High Wizards role.") + (list.length > 25 ? "\n\nShowing the first 25 members." : "") + "\n\nSelect a member below to inspect their assigned roles."
    : "⚠️ I couldn't find a role named **High Wizards** in this server. Create that role or check its exact name.");
  const rows: (ActionRowBuilder<StringSelectMenuBuilder> | ActionRowBuilder<ButtonBuilder>)[] = [];
  if (list.length) {
    const menu = new StringSelectMenuBuilder().setCustomId(COUNCIL_PREFIX + ":admin-access:member").setPlaceholder("Select a High Wizards member").setMinValues(1).setMaxValues(1).addOptions(list.slice(0, 25).map(member => ({ label: member.displayName.slice(0, 100), value: member.id, description: "High Wizards role" })));
    rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu));
  }
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button("🔄 Refresh Admin List", COUNCIL_PREFIX + ":admin-access", ButtonStyle.Secondary), backButton()));
  await interaction.editReply({ embeds: [embed], components: rows });
}

async function showBounties(interaction: ButtonInteraction) { const bounties = await bountyStore.getActive(interaction.guildId ?? ""); const description = bounties.length ? bounties.map(bounty => `📜 **${bounty.dinos.join(", ")}** — ${bounty.stats.join(", ")} ▸ 40–50`).join("\n") : "No active bounties."; await interaction.update({ embeds: [new EmbedBuilder().setTitle("📜 Bounties").setDescription(description)], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("✨ Start Bounty", `${COUNCIL_PREFIX}:bounties:start`)), backButtonRow()] }); }
async function showRewards(interaction: ButtonInteraction) { const activeRaffles = (await raffleStore.all()).filter(raffle => interaction.guildId === raffle.guildId && Date.now() < raffle.endsAt && !raffle.ended); const user = await sigilStore.getUser(interaction.guildId ?? "", interaction.user.id); const components = buildShopComponents(activeRaffles); components.push(backButtonRow() as never); const activeText = activeRaffles.length ? activeRaffles.slice(0, 10).map(raffle => `🎟️ **${raffle.name}** — ${raffle.prize} • Ends <t:${Math.floor(raffle.endsAt / 1000)}:R>`).join("\n") : "No active community giveaway is available for redemption right now."; const embed = new EmbedBuilder().setTitle("🛍️ Sigil Shop").setDescription(["Trade your Sigils for community giveaway entries.", `Exchange rate: **${SIGILS_PER_RAFFLE_ENTRY} sigils = 1 raffle entry**.`, `Current balance: **${user.balance} sigils**.`].join("\n")).addFields({ name: "🎟️ Active Giveaways", value: activeText, inline: false }).setTimestamp(); await interaction.update({ embeds: [embed], components }); }
async function showStatistics(interaction: ButtonInteraction) { const users = await discordDirectoryService.listMembers(interaction.guildId ?? ""); const activeRaffles = (await raffleStore.all()).filter(raffle => raffle.guildId === interaction.guildId && !raffle.ended && raffle.endsAt > Date.now()).length; const activeBounties = (await bountyStore.getActive(interaction.guildId ?? "")).length; const events = await getUpcomingEvents(interaction.guildId ?? "", 1000); await interaction.update({ embeds: [new EmbedBuilder().setTitle("📊 Statistics").addFields({ name: "Members", value: `${users.length}`, inline: true }, { name: "Active giveaways", value: `${activeRaffles}`, inline: true }, { name: "Active bounties", value: `${activeBounties}`, inline: true }, { name: "Upcoming events", value: `${events.length}`, inline: true })], components: [backButtonRow()] }); }
async function showConfiguration(interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction, notice?: string) {
  const timezone = await getAdminTimezone(interaction.guildId ?? "", interaction.user.id);
  const timezoneText = timezone ? `**${timezone}**` : "⚠️ **Not set**";
  const description = [notice ?? null, `🌎 **My timezone:** ${timezoneText}`, "", "Set your timezone once. After that, every event or giveaway time you enter is interpreted in your own local timezone and converted automatically for Discord."].filter(Boolean).join("\n");
  await updateCouncilPanel(interaction, { embeds: [new EmbedBuilder().setTitle("⚙️ Configuration").setDescription(description)], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("🌎 My Timezone", `${COUNCIL_PREFIX}:configuration:timezone`)), backButtonRow()] });
}
function backButton() { return button("◀ Council", `${COUNCIL_PREFIX}:home`, ButtonStyle.Secondary); }
function backButtonRow() { return new ActionRowBuilder<ButtonBuilder>().addComponents(backButton()); }
function backRow() { return backButtonRow(); }
function button(label: string, customId: string, style = ButtonStyle.Primary) { return new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style); }
