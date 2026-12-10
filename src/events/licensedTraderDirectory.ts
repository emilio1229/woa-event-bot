import { Events, type Guild, type GuildMember, type PartialGuildMember } from "discord.js";
import type { BotClient } from "../index.js";
import { isLicensedTraderDirectoryAutoSyncEnabled, syncLicensedTraderDirectory } from "../services/licensedTraderDirectoryService.js";
import { logError } from "../utils/logger.js";

const TRADER_ROLE_NAME = "Licensed Trader";
const pendingSyncs = new Map<string, ReturnType<typeof setTimeout>>();

function scheduleDirectorySync(guild: Guild) {
  const existing = pendingSyncs.get(guild.id);
  if (existing) clearTimeout(existing);

  const timer = setTimeout(() => {
    pendingSyncs.delete(guild.id);
    void (async () => {
      if (!await isLicensedTraderDirectoryAutoSyncEnabled(guild.id)) return;
      await syncLicensedTraderDirectory(guild);
    })().catch(error => {
      logError("Licensed Trader directory update failed.", error, {
        guildId: guild.id,
        guildName: guild.name
      });
    });
  }, 500);

  pendingSyncs.set(guild.id, timer);
}

function memberIsTrader(member: GuildMember | PartialGuildMember): boolean {
  const role = member.guild.roles.cache.find(candidate => candidate.name === TRADER_ROLE_NAME);
  return Boolean(role && member.roles.cache.has(role.id));
}

export function registerLicensedTraderDirectoryHandlers(client: BotClient) {
  client.on(Events.GuildMemberAdd, member => {
    scheduleDirectorySync(member.guild);
  });

  client.on(Events.GuildMemberRemove, member => {
    scheduleDirectorySync(member.guild);
  });

  client.on(Events.GuildMemberUpdate, (oldMember, newMember) => {
    const wasTrader = memberIsTrader(oldMember);
    const isTrader = memberIsTrader(newMember);
    const traderProfileChanged =
      isTrader &&
      (oldMember.displayName !== newMember.displayName ||
        oldMember.user.avatar !== newMember.user.avatar);

    if (wasTrader !== isTrader || traderProfileChanged) {
      scheduleDirectorySync(newMember.guild);
    }
  });

  client.on(Events.GuildRoleCreate, role => {
    if (role.name === TRADER_ROLE_NAME) scheduleDirectorySync(role.guild);
  });

  client.on(Events.GuildRoleUpdate, (oldRole, newRole) => {
    if (oldRole.name === TRADER_ROLE_NAME || newRole.name === TRADER_ROLE_NAME) {
      scheduleDirectorySync(newRole.guild);
    }
  });

  client.on(Events.GuildRoleDelete, role => {
    if (role.name === TRADER_ROLE_NAME) scheduleDirectorySync(role.guild);
  });

  client.on(Events.UserUpdate, (_oldUser, newUser) => {
    for (const guild of client.guilds.cache.values()) {
      const member = guild.members.cache.get(newUser.id);
      if (member && memberIsTrader(member)) scheduleDirectorySync(guild);
    }
  });
}
