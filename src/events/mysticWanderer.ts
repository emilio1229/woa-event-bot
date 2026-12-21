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


function buildHelpResponse() {
  const gettingStarted = new EmbedBuilder()
    .setColor(0x542080)
    .setAuthor({ name: "✦ WIZARDS, WARLOCKS & WITCHES  /  PLAYER FIELD GUIDE" })
    .setTitle("🧙 THE MYSTIC WANDERER")
    .setDescription(
      "*Ahh, traveler! Welcome to the Realm. This guide maps the chambers, explains your progression, and shows you how to make the most of The Mystic Wanderer.*\n\n" +
      "**Your private gateway:** Type **/realm** in the server and open the Realm Portal. Its interactive controls and personal panels are private to you — other players cannot operate your panel."
    )
    .addFields(
      {
        name: "🌌 THE REALM PORTAL — /realm",
        value: "Your main menu for the bot. From here, open your WoA profile, rankings, XP statistics, achievements, Hall of Legends, member browser, Arcane Realm game, giveaways, weekly hunts, events, Field Codex and RuneBound Merchant.",
        inline: false
      },
      {
        name: "✦ COMMUNITY PROGRESSION",
        value: "Chat and take part in the community to build lifetime XP and levels. Your profile tracks your level, progression tier, lifetime XP, weekly and monthly activity, recent XP awards and rank. Your lifetime XP does not reset.",
        inline: false
      },
      {
        name: "💬 HOW COMMUNITY XP WORKS",
        value: "• Eligible chat messages earn **5 XP** each for your first 25 messages of the UTC day.\n• Your next 50 messages earn **2 XP** each; further messages earn **1 XP** each.\n• Sharing an attachment adds **2 bonus XP** to that message.\n• Receiving a reaction from another member earns **1 XP** per reacting member per UTC day. Self-reactions do not count.\n\nKeep it natural — the system is designed to reward genuine community participation, not message flooding.",
        inline: false
      },
      {
        name: "🏅 ACHIEVEMENTS & TITLES",
        value: "Unlock milestones as your lifetime XP and level grow. Your progression tier is based on your level, and unlocked display titles can be selected for your public WoA profile. Titles change your profile display, not your level or XP.",
        inline: false
      },
      {
        name: "🏆 RANKINGS & HALL OF LEGENDS",
        value: "Compare lifetime, monthly and weekly XP rankings. The Hall of Legends preserves the community's notable champions and monthly records. Browse Members lets you look up another member's public WoA profile.",
        inline: false
      }
    )
    .setFooter({ text: "Wizards of Ark • Your journey is recorded in the Realm" });

  const chambers = new EmbedBuilder()
    .setColor(0x35105C)
    .setTitle("📚 THE REALM'S CHAMBERS")
    .setDescription("Open **/realm** and choose a chamber. Each section has its own controls and instructions.")
    .addFields(
      {
        name: "🔮 ARCANE REALM — THE WIZARD GAME",
        value: "A separate, turn-based fantasy game. Create your Wizard, choose a class, gain game levels and XP, collect Sigils, equip armor, focuses, spells, relics and cosmetics, then enter PvE Trials or challenge another player's Wizard. Rankings and the Arcane Codex explain the game. **Arcane Realm progression is separate from ARK and community XP.**",
        inline: false
      },
      {
        name: "🎟️ RITUAL CHAMBER — GIVEAWAYS",
        value: "View active community giveaways available to you and open the giveaway post to enter. Players can also submit their own giveaway for High Council review, track submissions, and manage prize delivery or confirm winnings when applicable. Eligibility and closing times are set per giveaway.",
        inline: false
      },
      {
        name: "🏆 EVENT HALL — GATHERINGS",
        value: "Browse official WoA gatherings and approved player-hosted events. Check the description, map/location and local event time, then RSVP or leave an event. Players can submit an event, choose its timezone, set a capacity, and track or edit it while it awaits Council review.",
        inline: false
      },
      {
        name: "📜 HUNT BOARD — WEEKLY BOUNTIES",
        value: "Read the Council's active weekly hunt targets, required stats and any bonus objective. Always read the original bounty announcement for the complete rules and turn-in instructions before starting.",
        inline: false
      },
      {
        name: "🪄 RUNEBOUND MERCHANT",
        value: "Use the creature calculator to estimate approved minimum trade prices from the WoA creature tier, Tek status, base stats and mutation points. High mutation requests may require Council approval. The shop calculator also helps value listed goods, equipment and saddles using the approved schedule. Check the built-in pricing guide for item rules and restrictions.",
        inline: false
      },
      {
        name: "🧩 ARCANE RIDDLES",
        value: "Take part in community riddles when they are posted. Submit your answer through the riddle controls; your hint unlocks are personal and depend on your own incorrect attempts. Correct solutions can award Sigils as stated in the riddle.",
        inline: false
      },
      {
        name: "✨ THE MYSTIC WANDERER",
        value: "Mention the Wanderer in a Council-approved summon channel to bring up this guide. In selected spontaneous channels, the Wanderer may also make an occasional appearance in conversation. Spontaneous appearances and summon channels are configured separately by the Council.",
        inline: false
      },
      {
        name: "🔐 PRIVATE PANELS & HELP",
        value: "A normal @mention can only post this public, read-only guide — Discord does not allow a message mention to open an ephemeral panel. Use **/realm** for private interactive panels. If a feature has its own public event or riddle post, use the controls on that post as instructed.",
        inline: false
      }
    )
    .setFooter({ text: "The Realm awaits • Begin your journey with /realm" });

  return { embeds: [gettingStarted, chambers], components: [] };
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
