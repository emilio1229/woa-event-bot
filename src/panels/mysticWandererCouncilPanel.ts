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
    .setDescription("Control where the Wanderer may appear and how often. Settings are saved separately for this server. The Wanderer cannot post in channels that have not been selected.")
    .addFields(
      { name: "Status", value: settings.enabled && settings.channelIds.length ? "🟢 Enabled" : "🔴 Silent", inline: true },
      { name: "Daily appearance limit", value: String(settings.dailyLimit), inline: true },
      { name: "Today", value: (settings.dailyKey === new Date().toISOString().slice(0, 10) ? settings.dailyCount : 0) + " / " + settings.dailyLimit, inline: true },
      { name: "Minimum cooldown", value: settings.cooldownMinutes + " minutes", inline: true },
      { name: "Approved channels", value: channels, inline: false },
      { name: "Interaction styles", value: categories, inline: false }
    )
    .setFooter({ text: "Council controls • No reminders • No staff-directed jokes • Emergency silence is always available" });

  const channelMenu = new ChannelSelectMenuBuilder()
    .setCustomId(PREFIX + ":channels")
    .setPlaceholder("Select the channels where the Wanderer may speak")
    .setMinValues(1)
    .setMaxValues(25)
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);

  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelMenu),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        controlButton(settings.enabled ? "🔴 Silence Wanderer" : "🟢 Enable Wanderer", PREFIX + ":toggle", settings.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
        controlButton("🧹 Clear Channels & Silence", PREFIX + ":clear", ButtonStyle.Danger),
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
  if (interaction.isChannelSelectMenu() && interaction.customId === PREFIX + ":channels") {
    const channels = interaction.values.slice(0, 25);
    await updateMysticWandererSettings(interaction.guildId, { channelIds: channels });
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
    if (!settings.enabled && settings.channelIds.length === 0) {
      await interaction.reply({ content: "Select at least one approved channel before enabling the Wanderer.", ephemeral: true });
      return true;
    }
    await updateMysticWandererSettings(interaction.guildId, { enabled: !settings.enabled });
  } else if (action === "preview") {
    await interaction.reply({ content: "🧙 The Wanderer has a thought: \"I have traveled across seven realms today and still cannot remember why I entered this room.\"", ephemeral: true });
    return true;
  } else if (action === "clear") {
    await updateMysticWandererSettings(interaction.guildId, { enabled: false, channelIds: [] });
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
