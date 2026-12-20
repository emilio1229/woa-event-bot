import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  type ButtonInteraction,
  type Interaction,
  type StringSelectMenuInteraction
} from "discord.js";
import { bountyStore } from "../utils/bountyStore.js";
import { buildEventEmbed } from "../ui/eventEmbed.js";
import { endEvent, getEventById, getEventRsvpSummary, getUpcomingEvents } from "../services/eventService.js";
import { listPendingCommunityEvents } from "../services/communityEventService.js";

const PREFIX = "woa:council:management";

function backButton() {
  return new ButtonBuilder().setCustomId("woa:council:home").setLabel("◀ Back to Council").setStyle(ButtonStyle.Secondary);
}

export async function handleEventBountyManagement(interaction: Interaction): Promise<boolean> {
  if (!interaction.inGuild()) return false;
  if (!(interaction.isButton() || interaction.isStringSelectMenu())) return false;

  // Take over the existing Council Events/Bounties buttons so those panels
  // always expose the matching Start + End management controls.
  if (interaction.isButton() && interaction.customId === "woa:council:events") {
    await showEvents(interaction);
    return true;
  }
  if (interaction.isButton() && interaction.customId === "woa:council:bounties") {
    await showBounties(interaction);
    return true;
  }

  if (!interaction.customId.startsWith(`${PREFIX}:`)) return false;

  if (interaction.isButton()) {
    if (interaction.customId === `${PREFIX}:events:end`) {
      await showEventPicker(interaction);
      return true;
    }
    if (interaction.customId === `${PREFIX}:bounties:end`) {
      await showBountyPicker(interaction);
      return true;
    }
  }

  if (interaction.isStringSelectMenu()) {
    if (interaction.customId === `${PREFIX}:events:end:select`) {
      await finishEvent(interaction, interaction.values[0]);
      return true;
    }
    if (interaction.customId === `${PREFIX}:bounties:end:select`) {
      await finishBounty(interaction, interaction.values[0]);
      return true;
    }
  }

  return false;
}

async function showEvents(interaction: ButtonInteraction) {
  const guildId = interaction.guildId ?? "";
  const events = await getUpcomingEvents(guildId, 10);
  const pending = await listPendingCommunityEvents(guildId, 3);
  const officialDescription = events.length ? events.slice(0, 8).map(event =>
    "✦ **" + event.title + "**\n🗓️ <t:" + event.startAtUnix + ":F> • RSVP: **" + getEventRsvpSummary(event).going + "**\n" +
    (event.description || "No additional inscription.") + (event.notes ? "\n📝 " + event.notes : "")
  ).join("\n\n") : "*No official gatherings are currently inscribed.*";
  const communityDescription = pending.length ? pending.map(event =>
    "🌿 **" + event.title + "** — submitted by <@" + event.creatorId + ">\n🗺️ " + event.mapLocation + " • " + event.category +
    "\n🗓️ <t:" + event.startAtUnix + ":F> • " + event.timezone + "\n" + event.description
  ).join("\n\n") : "*No player-hosted gatherings await Council review.*";
  const description = ("**🌿 SUBMISSIONS AWAITING REVIEW**\n" + communityDescription + "\n\n**🏆 OFFICIAL WOA GATHERINGS**\n" + officialDescription).slice(0, 4000);
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (const event of pending) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`woa:council:community:approve:${event.id}`).setLabel("✅ Approve").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`woa:council:community:changes:${event.id}`).setLabel("📝 Request Changes").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`woa:council:community:reject:${event.id}`).setLabel("❌ Reject").setStyle(ButtonStyle.Danger)
  ));
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("woa:council:events:start").setLabel("✨ Open Event Hall").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`${PREFIX}:events:end`).setLabel("🛑 Conclude Event").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("woa:council:events:repost").setLabel("📣 Repost Gatherings").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("woa:council:community:review").setLabel("🌿 Review Submissions").setStyle(ButtonStyle.Success),
    backButton()
  ));
  await interaction.update({ embeds: [new EmbedBuilder().setColor(0x542080)
    .setAuthor({ name: "✦ THE WIZARDS OF ARK  /  THE EVENT HALL" })
    .setTitle("🏆 THE EVENT HALL")
    .setDescription("*The gathering ledger — where official celebrations and community-hosted adventures meet.*\n\n" + description)
    .setImage("https://raw.githubusercontent.com/emilio1229/The-Mystic-Wanderer/main/assets/Arcane%20Realm%20Panel.png")
    .setFooter({ text: "HIGH COUNCIL  ✦  EVENT STEWARDSHIP" })], components: rows });
}

async function showBounties(interaction: ButtonInteraction) {
  const bounties = await bountyStore.getActive(interaction.guildId ?? "");
  const description = bounties.length ? bounties.map((bounty, index) =>
    "**" + (index + 1) + ". " + bounty.dinos.join(", ") + "**\n⌁ Required stat: " + bounty.stats.join(", ") + " • Target range 40–50"
  ).join("\n\n") : "*The hunt board is quiet. The next challenge will be inscribed by the Council.*";
  await interaction.update({ embeds: [new EmbedBuilder().setColor(0x35105C)
    .setAuthor({ name: "✦ THE WIZARDS OF ARK  /  THE HUNT BOARD" })
    .setTitle("📜 THE WEEKLY HUNT")
    .setDescription("*A call to the survivors: seek the rare, prove your eye and bring your findings to the Realm.*\n\n" + description)
    .setImage("https://raw.githubusercontent.com/emilio1229/The-Mystic-Wanderer/main/assets/Bounty%20board%20panel.png")
    .setFooter({ text: "HIGH COUNCIL  ✦  WEEKLY HUNT" })], components: [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("woa:council:bounties:start").setLabel("✨ Inscribe Hunt").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`${PREFIX}:bounties:end`).setLabel("🛑 Conclude Hunt").setStyle(ButtonStyle.Danger),
      backButton()
    )
  ] });
}

async function showEventPicker(interaction: ButtonInteraction) {
  const events = await getUpcomingEvents(interaction.guildId ?? "", 25);
  if (!events.length) {
    await interaction.update({ embeds: [new EmbedBuilder().setTitle("🛑 End Event").setDescription("There are no active upcoming events to end.")], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] });
    return;
  }
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`${PREFIX}:events:end:select`)
    .setPlaceholder("Choose the event to end")
    .addOptions(events.map(event => ({ label: event.title.slice(0, 100), value: event.id, description: `Starts <t:${event.startAtUnix}:R>`.slice(0, 100) })));
  await interaction.update({ embeds: [new EmbedBuilder().setTitle("🛑 End Event").setDescription("Choose the active event you want to conclude. RSVPs will be preserved.")], components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu), new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] });
}

async function showBountyPicker(interaction: ButtonInteraction) {
  const bounties = (await bountyStore.getActive(interaction.guildId ?? "")).slice(0, 25);
  if (!bounties.length) {
    await interaction.update({ embeds: [new EmbedBuilder().setTitle("🛑 End Bounty").setDescription("There are no active bounties to end.")], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] });
    return;
  }
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`${PREFIX}:bounties:end:select`)
    .setPlaceholder("Choose the bounty to end")
    .addOptions(bounties.map(bounty => ({ label: bounty.dinos.join(", ").slice(0, 100), value: bounty.id, description: bounty.stats.join(", ").slice(0, 100) })));
  await interaction.update({ embeds: [new EmbedBuilder().setTitle("🛑 End Bounty").setDescription("Choose the active bounty you want to conclude.")], components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu), new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] });
}

async function finishEvent(interaction: StringSelectMenuInteraction, eventId: string) {
  const event = await getEventById(eventId);
  if (!event || event.guildId !== interaction.guildId) {
    await interaction.update({ embeds: [new EmbedBuilder().setTitle("🛑 End Event").setDescription("❌ That event could not be found.")], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] });
    return;
  }
  const ended = await endEvent(eventId);
  if (!ended) {
    await interaction.update({ embeds: [new EmbedBuilder().setTitle("🛑 End Event").setDescription("❌ The event could not be ended.")], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] });
    return;
  }
  if (event.messageId) {
    const channel = await interaction.client.channels.fetch(event.channelId).catch(() => null);
    const message = channel && "messages" in channel ? await channel.messages.fetch(event.messageId).catch(() => null) : null;
    if (message) {
      await message.edit({ embeds: [buildEventEmbed(ended).setTitle(`🔮 ${ended.title} — ENDED`)], components: [] }).catch(() => null);
    }
  }
  await interaction.update({ embeds: [new EmbedBuilder().setTitle("✅ Event Ended").setDescription(`**${event.title}** has been concluded.\n\n👥 Existing RSVPs were preserved in the event record.`)], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] });
}

async function finishBounty(interaction: StringSelectMenuInteraction, bountyId: string) {
  const bounty = await bountyStore.getById(bountyId);
  if (!bounty || bounty.guildId !== interaction.guildId || !bounty.active) {
    await interaction.update({ embeds: [new EmbedBuilder().setTitle("🛑 End Bounty").setDescription("❌ That bounty is no longer active.")], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] });
    return;
  }
  const ended = await bountyStore.deactivate(bountyId);
  if (!ended) {
    await interaction.update({ embeds: [new EmbedBuilder().setTitle("🛑 End Bounty").setDescription("❌ The bounty could not be ended.")], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] });
    return;
  }
  if (bounty.messageId) {
    const channel = await interaction.client.channels.fetch(bounty.channelId).catch(() => null);
    const message = channel && "messages" in channel ? await channel.messages.fetch(bounty.messageId).catch(() => null) : null;
    if (message) {
      await message.edit({ content: "🛑 **THE WEEKLY HUNT HAS ENDED**", components: [] }).catch(() => null);
    }
  }
  await interaction.update({ embeds: [new EmbedBuilder().setTitle("✅ Bounty Ended").setDescription(`**${bounty.dinos.join(", ")}** has been concluded.`)], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(backButton())] });
}
