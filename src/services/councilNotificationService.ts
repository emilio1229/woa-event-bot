import { EmbedBuilder, type Client } from "discord.js";
import { env } from "../config/env.js";

const COUNCIL_ROLE_FALLBACK = "1459963312895955064";

export async function notifyCouncilOfPendingApproval(
  client: Client,
  guildId: string,
  input: { kind: string; title: string; submittedBy: string; details?: string }
) {
  const guild = await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) {
    console.warn("Council DM notification skipped: guild unavailable", guildId);
    return;
  }

  const roleIds = env.councilRoleIds.length ? env.councilRoleIds : [COUNCIL_ROLE_FALLBACK];
  const members = await guild.members.fetch().catch(error => {
    console.warn("Council DM notification skipped: member fetch failed", error);
    return null;
  });
  if (!members) return;

  const recipients = [...members.values()].filter(member =>
    !member.user.bot && roleIds.some(roleId => member.roles.cache.has(roleId))
  );
  if (!recipients.length) {
    console.warn("Council DM notification skipped: no members found for configured Council roles", guildId);
    return;
  }

  const embed = new EmbedBuilder()
    .setColor(0x7B2CBF)
    .setTitle("🔔 HIGH COUNCIL • NEW REVIEW REQUIRED")
    .setDescription(
      "**" + input.kind + "**\n\n" +
      "**Submission:** " + input.title.slice(0, 180) + "\n" +
      "**Submitted by:** <@" + input.submittedBy + ">" +
      (input.details ? "\n" + input.details.slice(0, 700) : "") +
      "\n\nOpen **/council** and select **Notifications** to review the queue."
    )
    .setFooter({ text: "The Wizards of Ark • Council Dispatch" })
    .setTimestamp();

  const results = await Promise.allSettled(recipients.map(member =>
    member.send({ embeds: [embed], allowedMentions: { parse: [], users: [] } })
  ));
  const delivered = results.filter(result => result.status === "fulfilled").length;
  const failed = results.length - delivered;
  if (failed) console.warn("Council DM notification delivery:", { guildId, delivered, failed });
}
