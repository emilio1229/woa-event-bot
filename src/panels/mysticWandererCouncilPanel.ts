import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  EmbedBuilder,
  type Interaction
} from "discord.js";
import {
  getMysticWandererSettings,
  MYSTIC_WANDERER_CATEGORIES,
  updateMysticWandererSettings,
  type MysticWandererCategory
} from "../services/mysticWandererService.js";

const PREFIX = "woa:council:wanderer";

const CATEGORY_LABELS: Record<MysticWandererCategory, string> = {
  banter: "💬 Banter",
  random: "🎲 Random Thoughts",
  recognition: "✨ Recognition",
  mystery: "🔮 Mysteries"
};

function controlButton(label: string, customId: string, style = ButtonStyle.Secondary) {
  return new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style);
}

export async function buildMysticWandererCouncilPanel(guildId: string) {
  const settings = await getMysticWandererSettings(guildId);
  const channels = settings.channelIds.length ? settings.channelIds.map(id => "<#" + id + ">").join(", ") : "None selected — the Wanderer must remain silent.";
  const categories = MYSTIC_WANDERER_CATEGORIES.map(category =>
    (settings.interactionTypes.includes(category) ? "🟢 " : "⚫ ") + CATEGORY_LABELS[category]
  ).join("\n");
  const embed = new EmbedBuilder()
    .setColor(0x542080)
    .setTitle("🧙 THE MYSTIC WANDERER")
    .setDescription("Council controls two separate channel lists: summon channels allow player @mentions; spontaneous channels allow the Wanderer to appear on its own. Settings are saved separately for this server.")
    .addFields(
      { name: "Summon channels", value: settings.summonChannelIds.length ? settings.summonChannelIds.map(id => "<#" + id + ">").join(", ") : "None selected — mentions are ignored.", inline: false },
      { name: "Daily appearance limit", value: String(settings.dailyLimit), inline: true },
      { name: "Today", value: (settings.dailyKey === new Date().toISOString().slice(0, 10) ? settings.dailyCount : 0) + " / " + settings.dailyLimit, inline: true },
      { name: "Minimum cooldown", value: settings.cooldownMinutes + " minutes", inline: true },
      { name: "Spontaneous channels", value: channels, inline: false },
      { name: "Interaction styles", value: categories, inline: false }
    )
    .setFooter({ text: "Council controls • No reminders • No staff-directed jokes • Emergency silence is always available" });

  const channelMenu = new ChannelSelectMenuBuilder()
    .setCustomId(PREFIX + ":channels")
    .setPlaceholder("Select spontaneous appearance channels")
    .setMinValues(1)
    .setMaxValues(25)
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);

  const summonMenu = new ChannelSelectMenuBuilder()
    .setCustomId(PREFIX + ":summon-channels")
    .setPlaceholder("Select channels where players may summon the Wanderer")
    .setMinValues(1)
    .setMaxValues(25)
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);

  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(summonMenu),
      new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelMenu),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        controlButton(settings.enabled ? "🔴 Silence Wanderer" : "🟢 Enable Wanderer", PREFIX + ":toggle", settings.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
        controlButton("🧹 Clear Auto-Post Channels", PREFIX + ":clear", ButtonStyle.Danger),
        controlButton("🚫 Clear Summon Channels", PREFIX + ":clear-summon", ButtonStyle.Danger),
        controlButton("👁️ Preview", PREFIX + ":preview"),
        controlButton("◀ Council", "woa:council:home")
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        controlButton("Daily Limit: " + settings.dailyLimit, PREFIX + ":daily"),
        controlButton("Cooldown: " + settings.cooldownMinutes + "m", PREFIX + ":cooldown")
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        ...MYSTIC_WANDERER_CATEGORIES.map(category => controlButton(
          (settings.interactionTypes.includes(category) ? "✓ " : "✕ ") + CATEGORY_LABELS[category],
          PREFIX + ":category:" + category,
          settings.interactionTypes.includes(category) ? ButtonStyle.Success : ButtonStyle.Secondary
        ))
      )
    ]
  };
}

export async function handleMysticWandererCouncilPanel(interaction: Interaction): Promise<boolean> {
  if (!interaction.inGuild() || !interaction.guildId) return false;
  if (interaction.isChannelSelectMenu() && (interaction.customId === PREFIX + ":channels" || interaction.customId === PREFIX + ":summon-channels")) {
    const channels = interaction.values.slice(0, 25);
    if (interaction.customId === PREFIX + ":summon-channels") {
      await updateMysticWandererSettings(interaction.guildId, { summonChannelIds: channels });
    } else {
      await updateMysticWandererSettings(interaction.guildId, { channelIds: channels });
    }
    await interaction.update(await buildMysticWandererCouncilPanel(interaction.guildId));
    return true;
  }

  if (!interaction.isButton() || !interaction.customId.startsWith(PREFIX + ":")) return false;
  const settings = await getMysticWandererSettings(interaction.guildId);
  const action = interaction.customId.slice((PREFIX + ":").length);

  if (action === "home") {
    await interaction.update(await buildMysticWandererCouncilPanel(interaction.guildId));
    return true;
  } else if (action === "toggle") {
    await updateMysticWandererSettings(interaction.guildId, { enabled: !settings.enabled });
  } else if (action === "preview") {
    await interaction.reply({ content: "🧙 The Wanderer has a thought: \"I have traveled across seven realms today and still cannot remember why I entered this room.\"", ephemeral: true });
    return true;
  } else if (action === "clear") {
    await updateMysticWandererSettings(interaction.guildId, { channelIds: [] });
  } else if (action === "clear-summon") {
    await updateMysticWandererSettings(interaction.guildId, { summonChannelIds: [] });
  } else if (action === "daily") {
    const values = [2, 3, 5];
    const current = values.indexOf(settings.dailyLimit);
    await updateMysticWandererSettings(interaction.guildId, { dailyLimit: values[(current + 1) % values.length] });
  } else if (action === "cooldown") {
    const values = [45, 60, 90];
    const current = values.indexOf(settings.cooldownMinutes);
    await updateMysticWandererSettings(interaction.guildId, { cooldownMinutes: values[(current + 1) % values.length] });
  } else if (action.startsWith("category:")) {
    const category = action.slice("category:".length) as MysticWandererCategory;
    if (!MYSTIC_WANDERER_CATEGORIES.includes(category)) return false;
    const next = settings.interactionTypes.includes(category)
      ? settings.interactionTypes.filter(value => value !== category)
      : [...settings.interactionTypes, category];
    await updateMysticWandererSettings(interaction.guildId, { interactionTypes: next });
  } else {
    return false;
  }

  await interaction.update(await buildMysticWandererCouncilPanel(interaction.guildId));
  return true;
}
