import { PermissionFlagsBits, type Client } from "discord.js";
import { env } from "../config/env.js";
import { prisma } from "../database/prisma.js";

const COUNCIL_ROLE_FALLBACK = "1459963312895955064";

export async function getBotCreatorId(client: Client): Promise<string | null> {
  try {
    const application = client.application;
    if (!application) return null;
    await application.fetch();
    const owner = application.owner as unknown as { id?: string; ownerId?: string; ownerUserId?: string } | null;
    return owner?.ownerId ?? owner?.ownerUserId ?? owner?.id ?? null;
  } catch (error) {
    console.warn("Could not resolve the bot application owner for Council notifications:", error);
    return null;
  }
}

export async function getCouncilDmPreference(guildId: string, userId: string): Promise<boolean> {
  const preference = await prisma.councilNotificationPreference.findUnique({
    where: { guildId_discordUserId: { guildId, discordUserId: userId } }
  });
  return preference?.enabled ?? false;
}

export async function setCouncilDmPreference(guildId: string, userId: string): Promise<boolean> {
  const enabled = !(await getCouncilDmPreference(guildId, userId));
  await prisma.councilNotificationPreference.upsert({
    where: { guildId_discordUserId: { guildId, discordUserId: userId } },
    create: { guildId, discordUserId: userId, enabled },
    update: { enabled }
  });
  return enabled;
}

export async function notifyCouncilOfPendingApproval(
  client: Client,
  guildId: string,
  input: { kind: string; title: string; submittedBy: string; details?: string }
) {
  const [guild, creatorId, preferences] = await Promise.all([
    client.guilds.fetch(guildId).catch(() => null),
    getBotCreatorId(client),
    prisma.councilNotificationPreference.findMany({ where: { guildId, enabled: true } })
  ]);
  if (!guild) {
    console.warn("Council DM notification skipped: guild unavailable", guildId);
    return;
  }

  const roleIds = env.councilRoleIds.length ? env.councilRoleIds : [COUNCIL_ROLE_FALLBACK];
  const recipientIds = new Set<string>();
  if (creatorId) recipientIds.add(creatorId);

  for (const preference of preferences) {
    if (preference.discordUserId === creatorId) continue;
    const member = await guild.members.fetch(preference.discordUserId).catch(() => null);
    if (!member || member.user.bot) continue;
    const isCouncil = roleIds.some(roleId => member.roles.cache.has(roleId));
    const isAdministrator = member.permissions.has(PermissionFlagsBits.Administrator);
    if (isCouncil || isAdministrator) recipientIds.add(member.id);
  }

  const embed = {
    color: 0x7B2CBF,
    title: "🔔 HIGH COUNCIL • NEW REVIEW REQUIRED",
    description:
      "**" + input.kind + "**\n\n" +
      "**Submission:** " + input.title.slice(0, 180) + "\n" +
      "**Submitted by:** <@" + input.submittedBy + ">" +
      (input.details ? "\n" + input.details.slice(0, 700) : "") +
      "\n\nOpen **/council** and select **Notifications** to review the queue.",
    footer: { text: "The Wizards of Ark • Council Dispatch" },
    timestamp: new Date().toISOString()
  };

  const results = await Promise.allSettled([...recipientIds].map(async userId => {
    const user = await client.users.fetch(userId);
    await user.send({ embeds: [embed], allowedMentions: { parse: [], users: [] } });
  }));
  const delivered = results.filter(result => result.status === "fulfilled").length;
  const failed = results.length - delivered;
  if (failed) console.warn("Council DM notification delivery:", { guildId, delivered, failed });
}
