import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  TextChannel,
  type ButtonInteraction,
  type Guild,
  type GuildMember,
  type Message
} from "discord.js";
import { prisma } from "../database/prisma.js";
import { logError, logInfo } from "../utils/logger.js";

const TRADER_ROLE_NAME = "Licensed Trader";
const DIRECTORY_CHANNEL_NAME = "🏅➖approved-traders";
const DIRECTORY_MARKER = "WOA-LTD:";
const TRADERS_PER_MESSAGE = 8;
const DIRECTORY_COLOR = 0x7c3aed;

// Opcode 8 (Request Guild Members) is heavily rate-limited by Discord.
// Hydrate the member cache once per process; later directory syncs use the
// cache maintained by GuildMembers gateway events instead of requesting all
// guild members again.
const hydratedGuilds = new Set<string>();
const memberHydrationInFlight = new Map<string, Promise<void>>();

async function ensureGuildMembersLoaded(guild: Guild): Promise<void> {
  if (hydratedGuilds.has(guild.id)) return;
  const pending = memberHydrationInFlight.get(guild.id);
  if (pending) return pending;

  const hydration = guild.members.fetch()
    .then(() => { hydratedGuilds.add(guild.id); })
    .finally(() => { memberHydrationInFlight.delete(guild.id); });

  memberHydrationInFlight.set(guild.id, hydration);
  return hydration;
}

export type LicensedTraderDirectoryAction = {
  at: string;
  action: string;
  actorId: string | null;
  detail: string | null;
};

function parseHistory(raw: string | null | undefined): LicensedTraderDirectoryAction[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is LicensedTraderDirectoryAction =>
      Boolean(item && typeof item === "object" && "at" in item && "action" in item)
    ) : [];
  } catch {
    return [];
  }
}

type DirectoryStateUpdates = {
  autoSyncEnabled?: boolean;
  channelId?: string;
  messageIds?: string[];
  traderCount?: number;
  pageCount?: number;
  lastSyncedAt?: Date;
  lastError?: string | null;
};

async function recordAction(
  guildId: string,
  action: string,
  actorId: string | null,
  detail: string | null,
  updates: DirectoryStateUpdates = {}
) {
  const current = await prisma.licensedTraderDirectoryState.findUnique({ where: { guildId } });
  const history = [...parseHistory(current?.history), {
    at: new Date().toISOString(),
    action,
    actorId,
    detail
  }].slice(-12);

  await prisma.licensedTraderDirectoryState.upsert({
    where: { guildId },
    create: {
      guildId,
      channelId: current?.channelId ?? "",
      messageIds: current?.messageIds ?? [],
      autoSyncEnabled: current?.autoSyncEnabled ?? true,
      traderCount: current?.traderCount ?? 0,
      pageCount: current?.pageCount ?? 0,
      history: JSON.stringify(history),
      lastAction: action,
      lastActorId: actorId,
      ...updates
    },
    update: {
      history: JSON.stringify(history),
      lastAction: action,
      lastActorId: actorId,
      ...updates
    }
  });
}

function parseAffiliations(raw: string | null | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  } catch { return {}; }
}

export async function setLicensedTraderAffiliation(guildId: string, userId: string, affiliation: string, actorId: string) {
  const current = await getLicensedTraderDirectoryState(guildId);
  const affiliations = parseAffiliations(current?.affiliations);
  if (affiliation) affiliations[userId] = affiliation; else delete affiliations[userId];
  await prisma.licensedTraderDirectoryState.upsert({
    where: { guildId },
    create: { guildId, channelId: "", affiliations: JSON.stringify(affiliations) },
    update: { affiliations: JSON.stringify(affiliations) }
  });
  await recordAction(guildId, affiliation ? "Trader affiliation updated" : "Trader affiliation cleared", actorId, userId + (affiliation ? ": " + affiliation : ""));
}

function buildDirectoryPages(guildId: string, members: GuildMember[], affiliations: Record<string, string> = {}) {
  // The page is a directory spread: one shop section per embed, with all
  // merchants from that shop listed together instead of one embed per trader.
  const groups = new Map<string, { label: string; members: GuildMember[] }>();
  for (const member of members) {
    const label = (affiliations[member.id] || "Independent Traders").trim() || "Independent Traders";
    const key = label.toLocaleLowerCase();
    const group = groups.get(key) ?? { label, members: [] };
    group.members.push(member);
    groups.set(key, group);
  }

  const orderedGroups = [...groups.values()].sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { sensitivity: "base" })
  );
  for (const group of orderedGroups) {
    group.members.sort((a, b) =>
      (a.displayName || a.user.username).localeCompare(b.displayName || b.user.username, undefined, { sensitivity: "base" })
    );
  }

  // Keep each shop together. Only split a shop if its roster exceeds the
  // practical size of a single Discord embed.
  const shopSections: EmbedBuilder[] = [];
  for (const group of orderedGroups) {
    const chunks: GuildMember[][] = [];
    let chunk: GuildMember[] = [];
    let length = 0;
    for (const member of group.members) {
      const displayName = member.displayName || member.user.username;
      const row = "• **" + displayName + "** ([avatar](" + member.displayAvatarURL({ size: 128 }) + "))";
      if (chunk.length >= 24 || length + row.length + 1 > 3800) {
        chunks.push(chunk);
        chunk = [];
        length = 0;
      }
      chunk.push(member);
      length += row.length + 1;
    }
    if (chunk.length > 0 || chunks.length === 0) chunks.push(chunk);

    chunks.forEach((shopMembers, partIndex) => {
      const isIndependent = group.label.toLocaleLowerCase() === "independent traders";
      const title = isIndependent ? "🧙 Independent Traders" : "🏪 " + group.label;
      const description = shopMembers.length
        ? shopMembers.map(member => {
            const displayName = member.displayName || member.user.username;
            return "• **" + displayName + "** ([avatar](" + member.displayAvatarURL({ size: 128 }) + "))";
          }).join("\n")
        : "No licensed merchants are currently listed.";
      shopSections.push(
        new EmbedBuilder()
          .setColor(DIRECTORY_COLOR)
          .setTitle(title + (chunks.length > 1 ? " • Continued " + (partIndex + 1) : ""))
          .setDescription(description)
          .setFooter({ text: "WIZARDS OF ARK • " + shopMembers.length + " LICENSED MERCHANT" + (shopMembers.length === 1 ? "" : "S") })
      );
    });
  }

  const shopsPerPage = 8;
  const pageCount = Math.max(1, Math.ceil(shopSections.length / shopsPerPage));
  const pages: EmbedBuilder[][] = [];
  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const banner = new EmbedBuilder()
      .setImage("https://raw.githubusercontent.com/emilio1229/woa-event-bot/main/assets/Registered_Traders__Fantasy_Guild_Banner.png");
    const header = new EmbedBuilder()
      .setColor(DIRECTORY_COLOR)
      .setTitle("📖 WIZARDS OF ARK | TRADING REGISTRY")
      .setDescription(
        members.length === 0
          ? "✨ **The marketplace roster is currently empty.**\n\nLicensed Traders will appear here automatically when they receive the approved role."
          : "🪄 **" + members.length + " ACTIVE LICENSED TRADER" + (members.length === 1 ? "" : "S") + "**\n\nBrowse the marketplace by Tribe / Shop. Merchants from each shop are kept together.\n\n📖 **Page " + (pageIndex + 1) + " of " + pageCount + " • " + shopSections.length + " SHOP SECTION" + (shopSections.length === 1 ? "" : "S") + "**"
      )
      .setFooter({ text: "WIZARDS OF ARK • OFFICIAL TRADER REGISTRY" })
      .setTimestamp();
    const sections = shopSections.slice(pageIndex * shopsPerPage, (pageIndex + 1) * shopsPerPage);
    pages.push([banner, header, ...sections]);
  }
  return pages;
}

function buildDirectoryComponents(guildId: string, pageIndex: number, pageCount: number) {
  if (pageCount <= 1) return [];
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("woa:ltd:page:" + guildId + ":" + Math.max(0, pageIndex - 1))
      .setLabel("◀ Previous")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(pageIndex <= 0),
    new ButtonBuilder()
      .setCustomId("woa:ltd:page:" + guildId + ":" + Math.min(pageCount - 1, pageIndex + 1))
      .setLabel("Next ▶")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(pageIndex >= pageCount - 1)
  )];
}

function invisibleDirectoryMarker(guildId: string, pageIndex: number): string {
  const marker = DIRECTORY_MARKER + guildId + ":" + pageIndex;
  return Array.from(marker)
    .map(character => character.charCodeAt(0).toString(2).padStart(16, "0"))
    .join("")
    .replace(/0/g, "\u200B")
    .replace(/1/g, "\u200C");
}

function readDirectoryPageIndex(message: Message, guildId: string, orderedMemberIds: string[] = []): number | null {
  const prefix = DIRECTORY_MARKER + guildId + ":";
  const invisibleBits = message.content.replace(/\u200B/g, "0").replace(/\u200C/g, "1");
  if (invisibleBits.length > 0 && invisibleBits.length % 16 === 0 && /^[01]+$/.test(invisibleBits)) {
    let decoded = "";
    for (let index = 0; index < invisibleBits.length; index += 16) {
      decoded += String.fromCharCode(Number.parseInt(invisibleBits.slice(index, index + 16), 2));
    }
    if (decoded.startsWith(prefix)) {
      const pageIndex = Number.parseInt(decoded.slice(prefix.length), 10);
      if (Number.isInteger(pageIndex) && pageIndex >= 0) return pageIndex;
    }
  }

  const header = message.embeds.find(embed => embed.title === "🏪 WIZARDS OF ARK | TRADING REGISTRY");
  if (header) {
    const firstTraderName = message.embeds[2]?.author?.name;
    if (!firstTraderName) return 0;
    const ordinal = orderedMemberIds.findIndex(id =>
      message.guild?.members.cache.get(id)?.displayName === firstTraderName
    );
    if (ordinal >= 0) return Math.floor(ordinal / TRADERS_PER_MESSAGE);
  }

  // Legacy recovery for directory posts created before the marker was hidden.
  for (const embed of message.embeds) {
    const footer = embed.footer?.text ?? "";
    const markerPosition = footer.lastIndexOf(prefix);
    if (markerPosition < 0) continue;
    const rawIndex = footer.slice(markerPosition + prefix.length).trim();
    const pageIndex = Number.parseInt(rawIndex, 10);
    if (Number.isInteger(pageIndex) && pageIndex >= 0) return pageIndex;
  }
  return null;
}

export async function getLicensedTraderDirectoryState(guildId: string) {
  return prisma.licensedTraderDirectoryState.findUnique({ where: { guildId } });
}

export async function isLicensedTraderDirectoryAutoSyncEnabled(guildId: string): Promise<boolean> {
  const state = await getLicensedTraderDirectoryState(guildId);
  return state?.autoSyncEnabled ?? true;
}

export async function setLicensedTraderDirectoryAutoSync(
  guildId: string,
  enabled: boolean,
  actorId: string
) {
  await recordAction(guildId, enabled ? "Auto-sync resumed" : "Auto-sync paused", actorId, null, {
    autoSyncEnabled: enabled
  });
  return getLicensedTraderDirectoryState(guildId);
}

export async function getLicensedTraderDirectoryOverview(guild: Guild) {
  await Promise.all([guild.roles.fetch(), guild.channels.fetch(), ensureGuildMembersLoaded(guild)]);

  const channel = guild.channels.cache.find(
    (candidate): candidate is TextChannel =>
      candidate instanceof TextChannel && candidate.name === DIRECTORY_CHANNEL_NAME
  ) ?? null;
  const role = guild.roles.cache.find(candidate => candidate.name === TRADER_ROLE_NAME) ?? null;
  const members = role
    ? Array.from(guild.members.cache.values())
        .filter(member => !member.user.bot && member.roles.cache.has(role.id))
        .sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { sensitivity: "base" }))
    : [];

  const state = await getLicensedTraderDirectoryState(guild.id);
  const expectedPages = buildDirectoryPages(guild.id, members, parseAffiliations(state?.affiliations)).length;
  let markedMessages = 0;
  const recoveredPages = new Set<number>();
  const visibleTraderIds = new Set<string>();
  if (channel) {
    const recentMessages = await channel.messages.fetch({ limit: 100 });
    for (const message of recentMessages.values()) {
      if (message.author.id !== guild.client.user?.id) continue;
      const pageIndex = readDirectoryPageIndex(message, guild.id, members.map(member => member.id));
      if (pageIndex === null) continue;
      markedMessages += 1;
      recoveredPages.add(pageIndex);
      for (const embed of message.embeds.slice(2)) {
        const traderName = embed.author?.name;
        if (!traderName) continue;
        const matchingMember = members.find(member => member.displayName === traderName);
        if (matchingMember) visibleTraderIds.add(matchingMember.id);
      }
    }
  }

  const hasDirectoryMessage = recoveredPages.size > 0;
  const missingTraderEntries = hasDirectoryMessage ? 0 : members.length;
  const extraTraderEntries = 0;


  return {
    channel,
    role,
    members,
    state,
    expectedPages,
    foundPages: hasDirectoryMessage ? expectedPages : 0,
    markedMessages,
    missingPages: hasDirectoryMessage ? 0 : expectedPages,
    duplicateMessages: Math.max(0, markedMessages - 1),
    missingTraderEntries,
    extraTraderEntries
  };
}

export async function refreshLicensedTraderDirectoryCount(guild: Guild, actorId: string) {
  const overview = await getLicensedTraderDirectoryOverview(guild);
  if (!overview.channel) throw new Error("The approved-traders channel was not found.");

  const pages = buildDirectoryPages(guild.id, overview.members, parseAffiliations(overview.state?.affiliations));
  const recentMessages = await overview.channel.messages.fetch({ limit: 100 });
  const recovered = new Map<number, Message>();
  for (const message of recentMessages.values()) {
    if (message.author.id !== guild.client.user?.id) continue;
    const pageIndex = readDirectoryPageIndex(message, guild.id, overview.members.map(member => member.id));
    if (pageIndex !== null) recovered.set(pageIndex, message);
  }

  const storedMessage = overview.state?.messageIds[0]
    ? await overview.channel.messages.fetch(overview.state.messageIds[0]).catch(() => null)
    : null;
  const message = storedMessage ?? recovered.values().next().value ?? null;
  if (message) {
    const currentPage = readDirectoryPageIndex(message, guild.id, overview.members.map(member => member.id)) ?? 0;
    const pageIndex = Math.min(Math.max(0, currentPage), pages.length - 1);
    await message.edit({
      content: invisibleDirectoryMarker(guild.id, pageIndex),
      embeds: pages[pageIndex],
      components: buildDirectoryComponents(guild.id, pageIndex, pages.length),
      allowedMentions: { parse: [] }
    });
  }

  await recordAction(guild.id, "Trader count refreshed", actorId, overview.members.length + " active traders; roster entries unchanged", {
    traderCount: overview.members.length,
    pageCount: overview.expectedPages
  });
  return overview;
}

export async function syncLicensedTraderDirectory(
  guild: Guild,
  options: { manual?: boolean; forceRebuild?: boolean; repairOnly?: boolean; actorId?: string; action?: string } = {}
): Promise<void> {
  const existingState = await getLicensedTraderDirectoryState(guild.id);
  if (!options.manual && existingState?.autoSyncEnabled === false) return;

  // Do not issue Gateway Opcode 8 from directory actions. The bot startup reconciliation\n  // and GuildMembers events maintain the member cache used for role filtering.\n  await Promise.all([guild.roles.fetch(), guild.channels.fetch()]);

  const channel = guild.channels.cache.find(
    (candidate): candidate is TextChannel =>
      candidate instanceof TextChannel && candidate.name === DIRECTORY_CHANNEL_NAME
  );

  if (!channel) {
    const error = new Error(DIRECTORY_CHANNEL_NAME);
    await recordAction(guild.id, "Sync failed", options.actorId ?? null, "Channel approved-traders was not found", {
      lastError: error.message
    });
    logError("Licensed Trader directory channel was not found.", error, {
      guildId: guild.id,
      expectedChannel: DIRECTORY_CHANNEL_NAME
    });
    throw error;
  }

  const role = guild.roles.cache.find(candidate => candidate.name === TRADER_ROLE_NAME) ?? null;
  if (!role) {
    logInfo("Licensed Trader role was not found; publishing an empty directory.", {
      guildId: guild.id,
      expectedRole: TRADER_ROLE_NAME
    });
  }

  const members = role
    ? Array.from(guild.members.cache.values())
        .filter(member => !member.user.bot && member.roles.cache.has(role.id))
        .sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { sensitivity: "base" }))
    : [];

  const state = await getLicensedTraderDirectoryState(guild.id);
  const recentMessages = await channel.messages.fetch({ limit: 100 });
  const recoveredMessages = new Map<number, Message>();
  const recognizedMessages = new Map<string, Message>();

  for (const message of recentMessages.values()) {
    if (message.author.id !== guild.client.user?.id) continue;
    const pageIndex = readDirectoryPageIndex(message, guild.id, members.map(member => member.id));
    if (pageIndex !== null) {
      recoveredMessages.set(pageIndex, message);
      recognizedMessages.set(message.id, message);
    }
  }

  if (options.forceRebuild) {
    const oldIds = new Set([
      ...(state?.messageIds ?? []),
      ...Array.from(recognizedMessages.keys())
    ]);
    for (const oldId of oldIds) await channel.messages.delete(oldId).catch(() => null);
    recoveredMessages.clear();
  }

  const pages = buildDirectoryPages(guild.id, members, parseAffiliations(state?.affiliations));
  const updatedMessageIds: string[] = [];
  const existingDirectoryMessage = options.forceRebuild
    ? null
    : (state?.messageIds[0]
        ? await channel.messages.fetch(state.messageIds[0]).catch(() => null)
        : null) ?? recoveredMessages.get(0) ?? recoveredMessages.values().next().value ?? null;
  const existingPageIndex = existingDirectoryMessage
    ? readDirectoryPageIndex(existingDirectoryMessage, guild.id, members.map(member => member.id)) ?? 0
    : 0;
  const pageIndex = Math.min(Math.max(0, existingPageIndex), pages.length - 1);
  let directoryMessage: Message<boolean> | null = existingDirectoryMessage;

  if (directoryMessage) {
    if (!options.repairOnly) {
      await directoryMessage.edit({
        content: invisibleDirectoryMarker(guild.id, pageIndex),
        embeds: pages[pageIndex],
        components: buildDirectoryComponents(guild.id, pageIndex, pages.length),
        allowedMentions: { parse: [] }
      });
    }
  } else {
    directoryMessage = await channel.send({
      content: invisibleDirectoryMarker(guild.id, 0),
      embeds: pages[0],
      components: buildDirectoryComponents(guild.id, 0, pages.length),
      allowedMentions: { parse: [] }
    });
  }
  updatedMessageIds.push(directoryMessage.id);

  const oldMessageIds = new Set([
    ...(state?.messageIds ?? []),
    ...Array.from(recognizedMessages.keys())
  ]);

  for (const oldMessageId of oldMessageIds) {
    if (updatedMessageIds.includes(oldMessageId)) continue;
    await channel.messages.delete(oldMessageId).catch(() => null);
  }

  const action = options.action ?? (options.manual ? "Manual sync" : "Automatic sync");
  await recordAction(guild.id, action, options.actorId ?? null, members.length + " active traders", {
    channelId: channel.id,
    messageIds: updatedMessageIds,
    traderCount: members.length,
    pageCount: pages.length,
    lastSyncedAt: new Date(),
    lastError: null
  });

  logInfo("Licensed Trader directory synchronized.", {
    guildId: guild.id,
    guildName: guild.name,
    traderCount: members.length,
    pageCount: pages.length,
    channelId: channel.id
  });
}

export async function handleLicensedTraderDirectoryPage(interaction: ButtonInteraction): Promise<boolean> {
  const match = interaction.customId.match(/^woa:ltd:page:(\d+):(\d+)$/);
  if (!match) return false;
  if (!interaction.guild || interaction.guild.id !== match[1]) {
    await interaction.reply({ content: "This directory control belongs to another server.", ephemeral: true });
    return true;
  }
  await interaction.deferUpdate();
  const overview = await getLicensedTraderDirectoryOverview(interaction.guild);
  const pages = buildDirectoryPages(interaction.guild.id, overview.members, parseAffiliations(overview.state?.affiliations));
  const requestedPage = Number(match[2]);
  const pageIndex = Math.min(Math.max(0, requestedPage), pages.length - 1);
  await interaction.message.edit({
    content: invisibleDirectoryMarker(interaction.guild.id, pageIndex),
    embeds: pages[pageIndex],
    components: buildDirectoryComponents(interaction.guild.id, pageIndex, pages.length),
    allowedMentions: { parse: [] }
  });
  await prisma.licensedTraderDirectoryState.updateMany({
    where: { guildId: interaction.guild.id },
    data: { messageIds: [interaction.message.id], pageCount: pages.length }
  });
  return true;
}

export async function getLicensedTraderDirectoryHistory(guildId: string) {
  const state = await getLicensedTraderDirectoryState(guildId);
  return parseHistory(state?.history);
}

export async function syncAllLicensedTraderDirectories(guilds: Iterable<Guild>): Promise<void> {
  for (const guild of guilds) {
    try {
      await syncLicensedTraderDirectory(guild);
    } catch (error) {
      logError("Licensed Trader directory startup sync failed.", error, {
        guildId: guild.id,
        guildName: guild.name
      });
    }
  }
}
