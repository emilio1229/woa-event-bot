import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType,
  EmbedBuilder, ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
  type Interaction, type ModalSubmitInteraction
} from "discord.js";
import { DateTime } from "luxon";
import {
  getMysticWandererSettings, MYSTIC_WANDERER_CATEGORIES, updateMysticWandererSettings,
  type MysticWandererCategory, type MysticWandererSchedule
} from "../services/mysticWandererService.js";

const PREFIX = "woa:council:wanderer";
const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const CATEGORY_LABELS: Record<MysticWandererCategory, string> = {
  banter: "💬 Banter", random: "🎲 Random Thoughts", recognition: "✨ Recognition", mystery: "🔮 Mysteries"
};
const button = (label: string, id: string, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const textField = (id: string, label: string, value: string, style = TextInputStyle.Short, max = 100) =>
  new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(true).setMaxLength(max).setValue(value);

function validTime(value: string) { return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value); }
function validDays(value: string) {
  const names = value.split(/[ ,]+/).map(v => v.trim().toLowerCase()).filter(Boolean);
  const days = names.map(v => DAY_LABELS.findIndex(day => day.toLowerCase() === v));
  return days.length > 0 && days.every(day => day >= 0) ? [...new Set(days)] : null;
}
function scheduleLabel(s: MysticWandererSchedule) {
  const days = s.days.map(day => DAY_LABELS[day]).join(",");
  return (s.enabled ? "🟢 " : "⏸️ ") + s.name.slice(0, 55) + " • " + s.startTime + "–" + s.endTime + " • " + (days || "No days");
}
function scheduleSummary(s: MysticWandererSchedule | undefined) {
  if (!s) return "Select a schedule above to configure its days, hours and approved channels.";
  return [
    "**" + s.name + "** — " + (s.enabled ? "Enabled" : "Paused"),
    "Hours: **" + s.startTime + "–" + s.endTime + "**",
    "Days: **" + (s.days.map(day => DAY_LABELS[day]).join(", ") || "None") + "**",
    "Appearance chance per eligible message: **" + s.chancePercent + "%**",
    "Approved channels: " + (s.channelIds.length ? s.channelIds.map(id => "<#" + id + ">").join(", ") : "None — this schedule cannot post.")
  ].join("\n");
}

export async function buildMysticWandererCouncilPanel(guildId: string, selectedId?: string, view: "main" | "settings" = "main") {
  const s = await getMysticWandererSettings(guildId);
  const selected = s.schedules.find(item => item.id === selectedId) ?? s.schedules[0];
  const selectedScheduleId = selected?.id ?? "";
  const scheduleOptions = s.schedules.slice(0, 25).map(item => ({ label: scheduleLabel(item).slice(0, 100), value: item.id, description: item.channelIds.length + " approved channel(s)" }));
  const embed = new EmbedBuilder().setColor(0x542080).setTitle("🧙 THE MYSTIC WANDERER — " + (view === "settings" ? "ACTIVITY SETTINGS" : "COUNCIL CONTROL"))
    .setDescription(view === "settings"
      ? "Configure exact numeric limits, the server timezone, and the Wanderer's interaction styles. No preset cycles."
      : "Build as many schedules as you need. Each schedule has its own exact hours, days, activity chance and approved channels. The master switch pauses everything without deleting settings.")
    .addFields(
      { name: "Master control", value: s.enabled ? "🟢 Enabled" : "🔴 Paused", inline: true },
      { name: "Server timezone", value: "`" + s.timezone + "`", inline: true },
      { name: "Today's appearances", value: (s.dailyKey === DateTime.now().setZone(s.timezone).toISODate() ? s.dailyCount : 0) + " / " + s.dailyLimit, inline: true },
      { name: "Daily maximum", value: String(s.dailyLimit), inline: true },
      { name: "Minimum gap", value: s.cooldownMinutes + " minutes", inline: true },
      { name: "Attempt chance", value: s.attemptChance + "% (legacy schedule only)", inline: true }
    );
  if (view === "main") {
    embed.addFields(
      { name: "Schedules • " + s.schedules.length, value: s.schedules.length ? s.schedules.slice(0, 8).map(scheduleLabel).join("\n") : "No schedules yet. Create one to begin using exact time windows." },
      { name: "Selected schedule", value: scheduleSummary(selected) },
      { name: "Summon channels", value: s.summonChannelIds.length ? s.summonChannelIds.map(id => "<#" + id + ">").join(", ") : "None — player summons are disabled." }
    );
    const summonMenu = new ChannelSelectMenuBuilder().setCustomId(PREFIX + ":summon-channels").setPlaceholder("Approved channels for admin summons").setMinValues(0).setMaxValues(25).setDefaultValues(...s.summonChannelIds.map(id => ({ id, type: "channel" as const }))).setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
    const rows: any[] = [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(summonMenu)];
    if (scheduleOptions.length) {
      const menu = new StringSelectMenuBuilder().setCustomId(PREFIX + ":select").setPlaceholder("Choose a schedule to manage").setMinValues(1).setMaxValues(1).addOptions(scheduleOptions);
      rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu));
      const channels = new ChannelSelectMenuBuilder().setCustomId(PREFIX + ":schedule-channels:" + selectedScheduleId).setPlaceholder("Set this schedule's approved channels").setMinValues(0).setMaxValues(25).setDefaultValues(...(selected?.channelIds ?? []).map(id => ({ id, type: "channel" as const }))).setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
      rows.push(new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channels));
    }
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      button(s.enabled ? "🔴 Pause All" : "🟢 Enable All", PREFIX + ":master", s.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
      button("＋ New Schedule", PREFIX + ":new", ButtonStyle.Primary),
      button("✎ Edit Selected", PREFIX + ":edit:" + selectedScheduleId, ButtonStyle.Primary),
      button(selected?.enabled ? "⏸ Pause Schedule" : "▶ Enable Schedule", PREFIX + ":toggle:" + selectedScheduleId),
      button("🗑 Delete", PREFIX + ":delete:" + selectedScheduleId, ButtonStyle.Danger)
    ));
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      button("⚙ Limits & Personality", PREFIX + ":settings", ButtonStyle.Primary),
      button("👁 Preview", PREFIX + ":preview"),
      button("🚫 Clear Summon Channels", PREFIX + ":clear-summon", ButtonStyle.Danger),
      button("◀ Council", "woa:council:home")
    ));
    return { embeds: [embed], components: rows };
  }
  embed.addFields(
    { name: "Interaction styles", value: MYSTIC_WANDERER_CATEGORIES.map(category => (s.interactionTypes.includes(category) ? "🟢 " : "⚫ ") + CATEGORY_LABELS[category]).join("\n") },
    { name: "Legacy spontaneous channels", value: s.channelIds.length ? s.channelIds.map(id => "<#" + id + ">").join(", ") : "None selected. These are used only when no schedules exist." }
  );
  const legacyChannels = new ChannelSelectMenuBuilder().setCustomId(PREFIX + ":legacy-channels").setPlaceholder("Legacy spontaneous channels (used only without schedules)").setMinValues(0).setMaxValues(25).setDefaultValues(...s.channelIds.map(id => ({ id, type: "channel" as const }))).setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
  const categoryMenu = new StringSelectMenuBuilder().setCustomId(PREFIX + ":categories").setPlaceholder("Choose enabled interaction styles").setMinValues(0).setMaxValues(MYSTIC_WANDERER_CATEGORIES.length).addOptions(MYSTIC_WANDERER_CATEGORIES.map(category => ({ label: CATEGORY_LABELS[category], value: category, default: s.interactionTypes.includes(category) })));
  return { embeds: [embed], components: [
    new ActionRowBuilder<ButtonBuilder>().addComponents(button("✎ Edit numeric limits", PREFIX + ":limits"), button("🌎 Set server timezone", PREFIX + ":timezone"), button("◀ Back to schedules", PREFIX + ":back")),
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(categoryMenu),
    new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(legacyChannels)
  ] };
}

function showScheduleModal(interaction: Interaction, schedule?: MysticWandererSchedule) {
  const modal = new ModalBuilder().setCustomId(PREFIX + ":save:" + (schedule?.id ?? "new")).setTitle(schedule ? "Edit Wanderer Schedule" : "Create Wanderer Schedule");
  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(textField("name", "Schedule name", schedule?.name ?? "Evening wander")),
    new ActionRowBuilder<TextInputBuilder>().addComponents(textField("start", "Start time (24h HH:MM)", schedule?.startTime ?? "18:00", TextInputStyle.Short, 5)),
    new ActionRowBuilder<TextInputBuilder>().addComponents(textField("end", "End time (24h HH:MM)", schedule?.endTime ?? "22:00", TextInputStyle.Short, 5)),
    new ActionRowBuilder<TextInputBuilder>().addComponents(textField("days", "Days (Sun,Mon,Tue,Wed,Thu,Fri,Sat)", schedule?.days.map(d => DAY_LABELS[d]).join(",") ?? "Mon,Tue,Wed,Thu,Fri", TextInputStyle.Short, 40)),
    new ActionRowBuilder<TextInputBuilder>().addComponents(textField("chance", "Appearance chance per message (0–100)", String(schedule?.chancePercent ?? 2), TextInputStyle.Short, 3))
  );
  return interaction.showModal(modal);
}

async function refresh(interaction: any, guildId: string, selectedId?: string, view: "main" | "settings" = "main") {
  const payload = await buildMysticWandererCouncilPanel(guildId, selectedId, view);
  if (interaction.isModalSubmit()) {
    if (interaction.isFromMessage()) await interaction.update(payload);
    else await interaction.reply({ ...payload, ephemeral: true });
  } else await interaction.update(payload);
}

export async function handleMysticWandererCouncilPanel(interaction: Interaction): Promise<boolean> {
  if (!interaction.inGuild() || !interaction.guildId) return false;
  const id = interaction.customId;
  if (interaction.isChannelSelectMenu()) {
    if (id === PREFIX + ":legacy-channels") {
      await updateMysticWandererSettings(interaction.guildId, { channelIds: interaction.values });
      await refresh(interaction, interaction.guildId, undefined, "settings");
      return true;
    }
    if (id === PREFIX + ":summon-channels") {
      await updateMysticWandererSettings(interaction.guildId, { summonChannelIds: interaction.values });
      await refresh(interaction, interaction.guildId);
      return true;
    }
    if (id.startsWith(PREFIX + ":schedule-channels:")) {
      const scheduleId = id.slice((PREFIX + ":schedule-channels:").length);
      const settings = await getMysticWandererSettings(interaction.guildId);
      const schedules = settings.schedules.map(item => item.id === scheduleId ? { ...item, channelIds: interaction.values } : item);
      await updateMysticWandererSettings(interaction.guildId, { schedules });
      await refresh(interaction, interaction.guildId, scheduleId);
      return true;
    }
  }
  if (interaction.isStringSelectMenu()) {
    if (id === PREFIX + ":select") { await refresh(interaction, interaction.guildId, interaction.values[0]); return true; }
    if (id === PREFIX + ":categories") {
      const categories = interaction.values.filter(value => MYSTIC_WANDERER_CATEGORIES.includes(value as MysticWandererCategory));
      await updateMysticWandererSettings(interaction.guildId, { interactionTypes: categories });
      await refresh(interaction, interaction.guildId, undefined, "settings");
      return true;
    }
  }
  if (interaction.isModalSubmit() && id.startsWith(PREFIX + ":")) {
    const settings = await getMysticWandererSettings(interaction.guildId);
    if (id.startsWith(PREFIX + ":save:")) {
      const scheduleId = id.slice((PREFIX + ":save:").length);
      const name = interaction.fields.getTextInputValue("name").trim();
      const startTime = interaction.fields.getTextInputValue("start").trim();
      const endTime = interaction.fields.getTextInputValue("end").trim();
      const days = validDays(interaction.fields.getTextInputValue("days"));
      const chancePercent = Number(interaction.fields.getTextInputValue("chance"));
      if (!name || !validTime(startTime) || !validTime(endTime) || !days || !Number.isInteger(chancePercent) || chancePercent < 0 || chancePercent > 100) {
        await interaction.reply({ content: "⚠️ Invalid schedule. Use HH:MM, valid day names, and a whole-number chance from 0 to 100.", ephemeral: true });
        return true;
      }
      const existing = settings.schedules.find(item => item.id === scheduleId);
      if (!existing && settings.schedules.length >= 25) {
        await interaction.reply({ content: "⚠️ The Council panel supports up to 25 schedules so every schedule remains directly selectable. Delete an unused schedule before adding another.", ephemeral: true });
        return true;
      }
      const next: MysticWandererSchedule = existing
        ? { ...existing, name, startTime, endTime, days, chancePercent }
        : { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), name, enabled: false, startTime, endTime, days, chancePercent, channelIds: [] };
      const schedules = existing ? settings.schedules.map(item => item.id === scheduleId ? next : item) : [...settings.schedules, next];
      await updateMysticWandererSettings(interaction.guildId, { schedules });
      await refresh(interaction, interaction.guildId, next.id);
      return true;
    }
    if (id === PREFIX + ":save-limits") {
      const dailyLimit = Number(interaction.fields.getTextInputValue("daily").trim());
      const cooldownMinutes = Number(interaction.fields.getTextInputValue("cooldown").trim());
      const attemptChance = Number(interaction.fields.getTextInputValue("attempt").trim());
      if (!Number.isSafeInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 10000 || !Number.isSafeInteger(cooldownMinutes) || cooldownMinutes < 0 || cooldownMinutes > 10080 || !Number.isInteger(attemptChance) || attemptChance < 0 || attemptChance > 100) {
        await interaction.reply({ content: "⚠️ Use a daily maximum from 1–10000, a minimum gap from 0–10080 minutes, and a chance from 0–100%.", ephemeral: true });
        return true;
      }
      await updateMysticWandererSettings(interaction.guildId, { dailyLimit, cooldownMinutes, attemptChance });
      await refresh(interaction, interaction.guildId, undefined, "settings");
      return true;
    }
    if (id === PREFIX + ":save-timezone") {
      const timezone = interaction.fields.getTextInputValue("timezone").trim();
      if (!DateTime.now().setZone(timezone).isValid) {
        await interaction.reply({ content: "⚠️ That is not a valid IANA timezone. Example: America/Phoenix or America/New_York.", ephemeral: true });
        return true;
      }
      await updateMysticWandererSettings(interaction.guildId, { timezone });
      await refresh(interaction, interaction.guildId, undefined, "settings");
      return true;
    }
  }
  if (!interaction.isButton() || !id.startsWith(PREFIX + ":")) return false;
  const action = id.slice((PREFIX + ":").length);
  const settings = await getMysticWandererSettings(interaction.guildId);
  if (action === "master") await updateMysticWandererSettings(interaction.guildId, { enabled: !settings.enabled });
  else if (action === "new") { await showScheduleModal(interaction); return true; }
  else if (action.startsWith("edit:")) {
    const selected = settings.schedules.find(item => item.id === action.slice(5));
    if (!selected) { await interaction.reply({ content: "Select a schedule first.", ephemeral: true }); return true; }
    await showScheduleModal(interaction, selected); return true;
  } else if (action.startsWith("toggle:")) {
    const scheduleId = action.slice(7);
    const schedules = settings.schedules.map(item => item.id === scheduleId ? { ...item, enabled: !item.enabled } : item);
    await updateMysticWandererSettings(interaction.guildId, { schedules });
  } else if (action.startsWith("delete:")) {
    const scheduleId = action.slice(7);
    if (!settings.schedules.some(item => item.id === scheduleId)) { await interaction.reply({ content: "Select a schedule first.", ephemeral: true }); return true; }
    await updateMysticWandererSettings(interaction.guildId, { schedules: settings.schedules.filter(item => item.id !== scheduleId) });
  } else if (action === "settings") { await refresh(interaction, interaction.guildId, undefined, "settings"); return true; }
  else if (action === "back") { await refresh(interaction, interaction.guildId); return true; }
  else if (action === "limits") {
    const modal = new ModalBuilder().setCustomId(PREFIX + ":save-limits").setTitle("Wanderer Activity Limits");
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(textField("daily", "Maximum appearances per server day", String(settings.dailyLimit), TextInputStyle.Short, 5)),
      new ActionRowBuilder<TextInputBuilder>().addComponents(textField("cooldown", "Minimum minutes between appearances", String(settings.cooldownMinutes), TextInputStyle.Short, 5)),
      new ActionRowBuilder<TextInputBuilder>().addComponents(textField("attempt", "Legacy chance per eligible message (0–100)", String(settings.attemptChance), TextInputStyle.Short, 3))
    );
    await interaction.showModal(modal); return true;
  } else if (action === "timezone") {
    const modal = new ModalBuilder().setCustomId(PREFIX + ":save-timezone").setTitle("Server Timezone");
    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(textField("timezone", "IANA timezone", settings.timezone, TextInputStyle.Short, 64)));
    await interaction.showModal(modal); return true;
  } else if (action === "preview") {
    await interaction.reply({ content: "🧙 The Wanderer has a thought: \"I have traveled across seven realms today and still cannot remember why I entered this room.\"", ephemeral: true });
    return true;
  } else if (action === "clear-summon") await updateMysticWandererSettings(interaction.guildId, { summonChannelIds: [] });
  else return false;
  await refresh(interaction, interaction.guildId);
  return true;
}
