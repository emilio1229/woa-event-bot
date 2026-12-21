import { EmbedBuilder, Events } from "discord.js";
import type { BotClient } from "../index.js";
import {
  claimMysticWandererAppearance,
  getMysticWandererSettings,
  type MysticWandererCategory
} from "../services/mysticWandererService.js";
import { logError } from "../utils/logger.js";

const recentByGuild = new Map<string, string[]>();

const LINES: Record<MysticWandererCategory, string[]> = {
  banter: [
    "I have crossed seven realms today and still cannot remember why I entered this room.",
    "Another breeding project? At this rate the family tree will need its own forest.",
    "I was going to offer some ancient wisdom, but I seem to have misplaced it.",
    "A bold plan. I shall observe from a safe and suitably dramatic distance."
  ],
  random: [
    "Important discovery: the dodo knows more than it lets on.",
    "I have decided that today feels suspiciously like a Tuesday. Even if it isn't.",
    "Has anyone seen my map? It keeps leading me to the snack cupboard.",
    "Today's wisdom: never challenge a dodo to a staring contest."
  ],
  recognition: [
    "Now that's the spirit! The Realm is a little brighter today.",
    "A fine moment for the chronicles. Someone fetch the imaginary quill!",
    "Kindness spotted in the wild. A rare and wonderful form of magic.",
    "Well done, traveler! Even the stars appear impressed."
  ],
  mystery: [
    "The stars are behaving strangely tonight. Or perhaps I am reading them upside down.",
    "I heard a whisper beyond the veil. It sounded suspiciously like someone asking for snacks.",
    "A curious thing is happening in the Realm. I shall investigate immediately after this nap.",
    "Somewhere, a very confused dodo has just made an important decision."
  ]
};

const SERIOUS_CONTENT = /\b(ban(?:ned)?|moderation|staff complaint|appeal|report|ticket|support|grief|grieving|death|dead|injur(?:y|ed)|scam|stolen|hack(?:ed|ing)?|abuse|harass(?:ment)?|refund|payment issue|crash|broken|bug report)\b/i;
const SERIOUS_CHANNEL = /\b(admin|staff|mod|moderation|support|ticket|log|report|appeal|council)\b/i;
const RECOGNITION_CONTEXT = /\b(thanks|thank you|congrats|congratulations|finally|we did it|got it|that helped|nice work|well done)\b/i;
const BANTER_CONTEXT = /\b(goodnight|good night|bed|sleep|breeding|breed|dodo|family tree)\b/i;

function chooseLine(guildId: string, category: MysticWandererCategory) {
  const recent = recentByGuild.get(guildId) ?? [];
  const options = LINES[category].filter(line => !recent.includes(line));
  const pool = options.length ? options : LINES[category];
  const line = pool[Math.floor(Math.random() * pool.length)];
  recentByGuild.set(guildId, [...recent, line].slice(-10));
  return line;
}

function cleanMention(content: string, botId: string) {
  return content.replace(new RegExp("<@!?" + botId + ">", "g"), "").trim().toLowerCase();
}

function buildHelpResponse() {
  const embed = new EmbedBuilder()
    .setColor(0x542080)
    .setTitle("🧙 THE MYSTIC WANDERER")
    .setDescription("Ahh, traveler! Seeking something within the Realm? I can point you toward the right chamber.")
    .addFields(
      { name: "🧙 My Profile", value: "View your level, lifetime XP, recent activity and progression.", inline: true },
      { name: "🏆 Rankings", value: "Explore lifetime, monthly and weekly community standings.", inline: true },
      { name: "🎖️ Achievements", value: "See your milestones and unlocked titles.", inline: true },
      { name: "🏰 Realm Portal", value: "Find events, community gatherings, giveaways and other Realm features.", inline: true },
      { name: "📜 Bounty Board", value: "See the current weekly hunts and their requirements.", inline: true },
      { name: "✨ Explore privately", value: "Use **/realm** to open your private, interactive Realm panel. Your panel and its controls will only be visible to you.", inline: false }
    )
    .setFooter({ text: "The Realm awaits • Your private portal opens with /realm" });
  return { embeds: [embed], components: [] };
}

export function registerMysticWandererHandlers(client: BotClient) {
  client.on(Events.MessageCreate, async message => {
    const botId = client.user?.id;
    if (!message.guildId || message.author.bot || message.webhookId || !botId) return;

    try {
      const settings = await getMysticWandererSettings(message.guildId);
      const directlySummoned = message.mentions.users.has(botId);

      // Direct summons are available in any channel in this server.
      // The approved-channel list only gates spontaneous appearances.
      if (directlySummoned) {
        if (!settings.enabled || !settings.summonChannelIds.includes(message.channelId)) return;
        // A message mention is not a Discord interaction, so it cannot open an ephemeral panel.
        // Keep this response informational only; players open their private controls with /realm.
        await message.reply({
          ...buildHelpResponse(),
          allowedMentions: { parse: [], repliedUser: false }
        });
        return;
      }

      if (!settings.enabled || !settings.channelIds.includes(message.channelId)) return;
      if (SERIOUS_CONTENT.test(message.content)) return;
      const channelName = "name" in message.channel && typeof message.channel.name === "string" ? message.channel.name : "";
      if (SERIOUS_CHANNEL.test(channelName)) return;

      const enabled = settings.interactionTypes.filter((value): value is MysticWandererCategory =>
        value === "banter" || value === "random" || value === "recognition" || value === "mystery"
      );
      if (!enabled.length || Math.random() > 0.02) return;

      let category: MysticWandererCategory | undefined;
      if (RECOGNITION_CONTEXT.test(message.content) && enabled.includes("recognition")) category = "recognition";
      else if (BANTER_CONTEXT.test(message.content) && enabled.includes("banter")) category = "banter";
      else {
        const ambient = enabled.filter(value => value === "random" || value === "mystery");
        const pool = ambient.length ? ambient : enabled;
        category = pool[Math.floor(Math.random() * pool.length)];
      }
      if (!category || !(await claimMysticWandererAppearance(message.guildId, message.channelId))) return;

      await message.reply({
        content: chooseLine(message.guildId, category),
        allowedMentions: { parse: [], repliedUser: false }
      });
    } catch (error) {
      logError("Mystic Wanderer message handler failed.", error, {
        guildId: message.guildId,
        channelId: message.channelId,
        messageId: message.id
      });
    }
  });
}
