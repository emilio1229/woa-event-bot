import {
  EmbedBuilder,
  TextChannel,
  type Guild,
  type GuildMember,
  type Message
} from "discord.js";
import { prisma } from "../database/prisma.js";
import { logError, logInfo } from "../utils/logger.js";

const TRADER_ROLE_NAME = "Licensed Trader";
const DIRECTORY_CHANNEL_NAME = "approved-traders";
const DIRECTORY_MARKER = "WOA-LTD:";
const TRADERS_PER_MESSAGE = 9;
const DIRECTORY_COLOR = 0x7c3aed;

function buildDirectoryPages(guildId: string, members: GuildMember[]) {
  const pageCount = Math.max(1, Math.ceil(members.length / TRADERS_PER_MESSAGE));
  const pages: EmbedBuilder[][] = [];

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const pageMembers = members.slice(
      pageIndex * TRADERS_PER_MESSAGE,
      (pageIndex + 1) * TRADERS_PER_MESSAGE
    );
    const marker = DIRECTORY_MARKER + guildId + ":" + pageIndex;

    const header = new EmbedBuilder()
      .setColor(DIRECTORY_COLOR)
      .setTitle("🪄 Licensed Trader Directory")
      .setDescription(
        members.length === 0
          ? "There are currently no active Licensed Traders."
          : "**" + members.length + " active Licensed Trader" + (members.length === 1 ? "" : "s") + "**\nBrowse the approved traders of the Wizards of Ark."
      )
      .setFooter({
        text: "Wizards of Ark • Page " + (pageIndex + 1) + "/" + pageCount + " • " + marker
      })
      .setTimestamp();

    const traderEmbeds = pageMembers.map(member =>
      new EmbedBuilder()
        .setColor(DIRECTORY_COLOR)
        .setAuthor({
          name: member.displayName || member.user.username,
          iconURL: member.displayAvatarURL({ size: 64 })
        })
        .setDescription("<@" + member.id + ">")
    );

    pages.push([header, ...traderEmbeds]);
  }

  return pages;
}

function readDirectoryPageIndex(message: Message, guildId: string): number | null {
  const prefix = DIRECTORY_MARKER + guildId + ":";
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

export async function syncLicensedTraderDirectory(guild: Guild): Promise<void> {
  await Promise.all([guild.roles.fetch(), guild.channels.fetch()]);

  const channel = guild.channels.cache.find(
    (candidate): candidate is TextChannel =>
      candidate instanceof TextChannel && candidate.name === DIRECTORY_CHANNEL_NAME
  );

  if (!channel) {
    logError("Licensed Trader directory channel was not found.", new Error(DIRECTORY_CHANNEL_NAME), {
      guildId: guild.id,
      expectedChannel: DIRECTORY_CHANNEL_NAME
    });
    return;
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

  const state = await prisma.licensedTraderDirectoryState.findUnique({
    where: { guildId: guild.id }
  });

  const recentMessages = await channel.messages.fetch({ limit: 100 });
  const recoveredMessages = new Map<number, Message>();

  for (const message of recentMessages.values()) {
    if (message.author.id !== guild.client.user?.id) continue;
    const pageIndex = readDirectoryPageIndex(message, guild.id);
    if (pageIndex !== null) recoveredMessages.set(pageIndex, message);
  }

  const pages = buildDirectoryPages(guild.id, members);
  const updatedMessageIds: string[] = [];

  for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
    const storedId = state?.messageIds[pageIndex];
    let message: Message<boolean> | null = storedId
      ? await channel.messages.fetch(storedId).catch(() => null)
      : null;

    if (!message) {
      message = recoveredMessages.get(pageIndex) ?? null;
    }

    if (message) {
      await message.edit({
        embeds: pages[pageIndex],
        allowedMentions: { parse: [] }
      });
    } else {
      message = await channel.send({
        embeds: pages[pageIndex],
        allowedMentions: { parse: [] }
      });
    }

    updatedMessageIds.push(message.id);
  }

  const oldMessageIds = new Set([
    ...(state?.messageIds ?? []),
    ...Array.from(recoveredMessages.values(), message => message.id)
  ]);

  for (const oldMessageId of oldMessageIds) {
    if (updatedMessageIds.includes(oldMessageId)) continue;
    await channel.messages.delete(oldMessageId).catch(() => null);
  }

  await prisma.licensedTraderDirectoryState.upsert({
    where: { guildId: guild.id },
    create: {
      guildId: guild.id,
      channelId: channel.id,
      messageIds: updatedMessageIds,
      lastSyncedAt: new Date()
    },
    update: {
      channelId: channel.id,
      messageIds: updatedMessageIds,
      lastSyncedAt: new Date()
    }
  });

  logInfo("Licensed Trader directory synchronized.", {
    guildId: guild.id,
    guildName: guild.name,
    traderCount: members.length,
    pageCount: pages.length,
    channelId: channel.id
  });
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
