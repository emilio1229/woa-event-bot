import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
  type Interaction
} from "discord.js";
import {
  getCommunityProfile,
  getCommunityLeaderboard,
  getCommunityXpBreakdown,
  getCommunityHallOfLegends,
  getCommunityMonthlyChampions,
  getUnlockedCommunityTitles,
  setCommunityDisplayTitle
} from "../services/communityProgressService.js";

const PREFIX = "woa:realm:community";
const HOME = "woa:realm:home";
const PURPLE = 0x542080;
const GOLD = 0xD6AE55;

function button(label: string, action: string, style: ButtonStyle = ButtonStyle.Secondary) {
  return new ButtonBuilder().setLabel(label).setCustomId(action === HOME ? HOME : PREFIX + ":" + action).setStyle(style);
}
function xp(value: number) { return value.toLocaleString("en-US") + " XP"; }

export async function buildCommunityProgressHomeSummary(guildId: string, userId: string) {
  const data = await getCommunityProfile(guildId, userId);
  const progress = data.progress;
  const barLength = 12;
  const filled = progress.percent >= 100 ? barLength : Math.round(progress.percent / 100 * barLength);
  const bar = "▰".repeat(filled) + "▱".repeat(barLength - filled);
  return "**" + progress.tier + " · Level " + progress.level + "**\n" +
    "✦ " + xp(data.profile.totalXp) + " lifetime\n" +
    bar + " **" + progress.percent + "%** to " + (progress.level >= 100 ? "maximum level" : "Level " + (progress.level + 1)) + "\n" +
    "This month: **" + xp(data.monthlyXp) + "** · Monthly rank: **" + (data.monthlyRank ? "#" + data.monthlyRank : "Unranked") + "**";
}

async function profileView(guildId: string, userId: string, viewerId: string) {
  const data = await getCommunityProfile(guildId, userId);
  const p = data.progress;
  const isSelf = userId === viewerId;
  const title = data.title || p.tier;
  const embed = new EmbedBuilder()
    .setColor(PURPLE)
    .setAuthor({ name: "✦ WIZARDS OF ARK  /  MEMBER PROFILE" })
    .setTitle("🪄 " + data.name)
    .setDescription("**" + title + "**\n" + p.tier + " · Level " + p.level + "\n\n" +
      (p.level >= 100 ? "▰▰▰▰▰▰▰▰▰▰▰▰ **MAX LEVEL**" :
        "▰".repeat(Math.round(p.percent / 100 * 12)) + "▱".repeat(12 - Math.round(p.percent / 100 * 12)) +
        " **" + p.percent + "%** to Level " + (p.level + 1)) +
      "\n" + (p.level >= 100 ? "The highest level has been reached." : xp(p.remaining) + " remaining"))
    .addFields(
      { name: "✦ Lifetime XP", value: xp(data.profile.totalXp), inline: true },
      { name: "🏆 Lifetime Rank", value: data.lifetimeRank ? "#" + data.lifetimeRank : "Unranked", inline: true },
      { name: "🌙 Monthly XP", value: xp(data.monthlyXp), inline: true },
      { name: "📅 Weekly XP", value: xp(data.weeklyXp), inline: true },
      { name: "🎖️ Progress Tier", value: p.tier, inline: true },
      { name: "📜 Selected Title", value: title, inline: true }
    )
    .setFooter({ text: "Wizards of Ark • WoA Community Profile" });
  if (data.avatarUrl) embed.setThumbnail(data.avatarUrl);
  const recent = data.recent.length
    ? data.recent.slice(0, 5).map(item => "• **+" + item.amount + " XP** — " + item.details + " · <t:" + Math.floor(item.createdAt.getTime() / 1000) + ":R>").join("\n")
    : "No XP activity recorded yet.";
  embed.addFields({ name: "Recent Activity", value: recent.slice(0, 1024), inline: false });
  const rows = [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button("🏆 Rankings", "leaderboard:lifetime"),
      button("📊 XP Statistics", "stats"),
      button("🏅 Achievements", "achievements")
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button("👤 Browse Members", "browse"),
      ...(isSelf ? [button("🏷️ Display Title", "titles")] : [button("My Profile", "profile")]),
      button("◀ Realm Panel", HOME)
    )
  ];
  return { embeds: [embed], components: rows };
}

async function leaderboardView(guildId: string, period: "lifetime" | "month" | "week") {
  const entries = await getCommunityLeaderboard(guildId, period);
  const heading = period === "lifetime" ? "LIFETIME RANKINGS" : period === "month" ? "MONTHLY ASCENSION" : "WEEKLY RANKINGS";
  const body = entries.length
    ? entries.map((entry, index) => {
        const medal = index === 0 ? "🥇" : index === 1 ? "🥈" : index === 2 ? "🥉" : "**" + (index + 1) + ".**";
        return medal + " **" + entry.name + "**\n" + entry.title + " · Level " + entry.level + " · **" + xp(entry.xp) + "**";
      }).join("\n\n")
    : "No community XP has been earned in this period yet. Be the first to climb the rankings.";
  const embed = new EmbedBuilder().setColor(GOLD).setAuthor({ name: "✦ WIZARDS OF ARK  /  COMMUNITY RANKINGS" })
    .setTitle("🏆 " + heading).setDescription(body)
    .setFooter({ text: period === "month" ? "Monthly XP resets at the start of each month • Lifetime XP is permanent" : "Wizards of Ark • Community Rankings" });
  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        button("Lifetime", "leaderboard:lifetime", period === "lifetime" ? ButtonStyle.Primary : ButtonStyle.Secondary),
        button("Monthly", "leaderboard:month", period === "month" ? ButtonStyle.Primary : ButtonStyle.Secondary),
        button("Weekly", "leaderboard:week", period === "week" ? ButtonStyle.Primary : ButtonStyle.Secondary)
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(button("👤 View Member Profile", "browse"), button("◀ Realm Panel", HOME))
    ]
  };
}

async function statisticsView(guildId: string, userId: string) {
  const [data, breakdown] = await Promise.all([
    getCommunityProfile(guildId, userId),
    getCommunityXpBreakdown(guildId, userId)
  ]);
  const sourceNames: Record<string, string> = { message: "Community Messages", reaction: "Reactions Received" };
  const lines = breakdown.length
    ? breakdown.map(item => "• **" + (sourceNames[item.source] || item.source) + "** — " + xp(item.xp) + " across " + item.awards + " awards").join("\n")
    : "No XP activity has been recorded yet.";
  const embed = new EmbedBuilder().setColor(PURPLE).setTitle("📊 YOUR XP STATISTICS")
    .setDescription("**Lifetime:** " + xp(data.profile.totalXp) + "\n**This month:** " + xp(data.monthlyXp) + "\n**This week:** " + xp(data.weeklyXp) + "\n\n**XP by activity**\n" + lines)
    .setFooter({ text: "Wizards of Ark • XP activity ledger" });
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ My Profile", "profile"), button("◀ Realm Panel", HOME))] };
}

async function achievementsView(guildId: string, userId: string) {
  const data = await getCommunityProfile(guildId, userId);
  const milestones = [
    { name: "First Steps", description: "Earn your first 100 lifetime XP.", xp: 100, level: 1 },
    { name: "Finding Your Feet", description: "Reach 1,000 lifetime XP.", xp: 1000, level: 1 },
    { name: "A Familiar Face", description: "Reach 5,000 lifetime XP.", xp: 5000, level: 1 },
    { name: "Dedicated", description: "Reach 25,000 lifetime XP.", xp: 25000, level: 1 },
    { name: "Veteran of WoA", description: "Reach 75,000 lifetime XP.", xp: 75000, level: 1 },
    { name: "The Long Road", description: "Reach Level 25.", xp: 0, level: 25 },
    { name: "Mastery", description: "Reach Level 50.", xp: 0, level: 50 },
    { name: "Beyond the Veil", description: "Reach Level 75.", xp: 0, level: 75 },
    { name: "Eternal", description: "Reach Level 100.", xp: 0, level: 100 }
  ];
  const lines = milestones.map(item => {
    const unlocked = data.profile.totalXp >= item.xp && data.progress.level >= item.level;
    return (unlocked ? "✅" : "🔒") + " **" + item.name + "** — " + item.description;
  });
  const unlocked = milestones.filter(item => data.profile.totalXp >= item.xp && data.progress.level >= item.level).length;
  const embed = new EmbedBuilder().setColor(PURPLE).setTitle("🏅 COMMUNITY ACHIEVEMENTS")
    .setDescription("**" + unlocked + " / " + milestones.length + " milestones unlocked**\n\n" + lines.join("\n"))
    .setFooter({ text: "Wizards of Ark • More rare and hidden achievements can be added over time" });
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ My Profile", "profile"), button("◀ Realm Panel", HOME))] };
}

async function hallView(guildId: string) {
  const [legends, champions] = await Promise.all([
    getCommunityHallOfLegends(guildId),
    getCommunityMonthlyChampions(guildId)
  ]);
  const championLines = champions.length
    ? champions.map(item => "• **" + item.monthKey + "** — " + item.displayName + " · " + xp(item.xp)).join("\n")
    : "The first monthly champion will be recorded when the first monthly competition closes.";
  const legendLines = legends.length
    ? legends.map((entry, index) => (index + 1) + ". **" + entry.name + "** — " + xp(entry.xp)).join("\n")
    : "The Hall is waiting for its first Level 100 member. The journey is long; the record will be permanent.";
  const embed = new EmbedBuilder().setColor(GOLD).setTitle("👑 HALL OF LEGENDS")
    .setDescription("**MONTHLY CHAMPIONS**\n" + championLines + "\n\n**LEVEL 100 LEGENDS**\n" + legendLines)
    .setFooter({ text: "Wizards of Ark • Permanent community records" });
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("🏆 Rankings", "leaderboard:lifetime"), button("◀ Realm Panel", HOME))] };
}

async function titleSelectionView(guildId: string, userId: string) {
  const data = await getCommunityProfile(guildId, userId);
  const titles = getUnlockedCommunityTitles(data.profile.totalXp);
  const select = new StringSelectMenuBuilder()
    .setCustomId(PREFIX + ":title-select")
    .setPlaceholder("Choose one of your unlocked titles")
    .setMinValues(1).setMaxValues(1)
    .addOptions(titles.map(title => ({
      label: title,
      value: title,
      description: title === data.title ? "Currently displayed on your profile" : "Unlocked title"
    })));
  return {
    embeds: [new EmbedBuilder().setColor(PURPLE).setTitle("🏷️ CHOOSE YOUR DISPLAY TITLE")
      .setDescription("Your unlocked titles are collected here. Choose one to display on your public WoA Profile. Your progression tier and level remain unchanged.")],
    components: [
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select),
      new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ My Profile", "profile"))
    ]
  };
}

function browseView() {
  const select = new UserSelectMenuBuilder().setCustomId(PREFIX + ":member-select")
    .setPlaceholder("Choose a WoA member to view their public profile")
    .setMinValues(1).setMaxValues(1);
  return {
    embeds: [new EmbedBuilder().setColor(PURPLE).setTitle("👤 BROWSE WOA PROFILES")
      .setDescription("Choose a member to view their public WoA Profile, progression tier, lifetime XP, monthly activity and achievements.")],
    components: [
      new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(select),
      new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ Realm Panel", HOME))
    ]
  };
}

export async function handleCommunityProgressInteraction(interaction: Interaction) {
  if (!interaction.isMessageComponent() || !interaction.customId.startsWith(PREFIX + ":")) return false;
  if (!interaction.guildId) {
    if (interaction.isButton()) await interaction.reply({ content: "Use WoA Community Progress inside the WoA server.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const action = interaction.customId.slice((PREFIX + ":").length);
  if (interaction.isStringSelectMenu() && action === "title-select") {
    const saved = await setCommunityDisplayTitle(interaction.guildId, interaction.user.id, interaction.values[0]);
    await interaction.update(await profileView(interaction.guildId, interaction.user.id, interaction.user.id));
    if (!saved) return true;
    return true;
  }
  if (interaction.isUserSelectMenu() && action === "member-select") {
    await interaction.update(await profileView(interaction.guildId, interaction.values[0], interaction.user.id));
    return true;
  }
  if (!interaction.isButton()) return true;
  if (action === "profile") await interaction.update(await profileView(interaction.guildId, interaction.user.id, interaction.user.id));
  else if (action === "browse") await interaction.update(browseView());
  else if (action === "titles") await interaction.update(await titleSelectionView(interaction.guildId, interaction.user.id));
  else if (action === "stats") await interaction.update(await statisticsView(interaction.guildId, interaction.user.id));
  else if (action === "achievements") await interaction.update(await achievementsView(interaction.guildId, interaction.user.id));
  else if (action === "hall") await interaction.update(await hallView(interaction.guildId));
  else if (action.startsWith("leaderboard:")) {
    const period = action.slice("leaderboard:".length);
    if (period !== "lifetime" && period !== "month" && period !== "week") await interaction.update(await leaderboardView(interaction.guildId, "lifetime"));
    else await interaction.update(await leaderboardView(interaction.guildId, period));
  } else return false;
  return true;
}
