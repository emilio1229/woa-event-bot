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
  const foundations = new EmbedBuilder()
    .setColor(0x542080)
    .setAuthor({ name: "✦ WIZARDS, WARLOCKS & WITCHES  /  PLAYER FIELD GUIDE" })
    .setTitle("🧙 THE MYSTIC WANDERER")
    .setDescription(
      "*Ahh, traveler! This is your map to the Mystic Wanderer and the systems of the WoA Realm.*\n\n" +
      "**Start here:** Use **/realm** to open your private, interactive Realm Portal. Only you can see and operate your panel. The bot's public player command is **/realm**; **/council** is reserved for authorized staff."
    )
    .addFields(
      {
        name: "🌌 THE REALM PORTAL",
        value: "Your gateway to Astral Selection, your WoA profile, XP statistics, achievements, rankings, Hall of Legends, member profiles, the Arcane Realm, giveaways, weekly hunts, events, the Field Codex and RuneBound Merchant.",
        inline: false
      },
      {
        name: "💬 COMMUNITY XP & LEVELS",
        value: "Genuine server participation builds permanent lifetime XP. Per UTC day: your first **25 messages earn 5 XP each**, the next **50 earn 2 XP each**, and further messages earn **1 XP each**. Sharing an attachment adds **2 XP** to that message. A reaction from another member earns the message author **1 XP**; self-reactions do not count, and each reactor can award that author only once per day. Bots and webhook messages do not count. Weekly standings reset Monday UTC; monthly standings reset at the start of each UTC month.",
        inline: false
      },
      {
        name: "👤 PROFILE, TITLES & ACHIEVEMENTS",
        value: "My WoA Profile shows your level, tier, lifetime XP, weekly/monthly XP, rank, selected title and recent activity. XP Statistics breaks down where your XP came from. Unlock milestones at **100, 1,000, 5,000, 25,000 and 75,000 lifetime XP**, plus Levels **25, 50, 75 and 100**. Choose an unlocked display title for your profile. Browse Members opens another player's public profile.",
        inline: false
      },
      {
        name: "🏆 RANKINGS & HALL OF LEGENDS",
        value: "Switch between lifetime, monthly and weekly community rankings. The Hall of Legends records monthly champions and Level 100+ Eternal Legends. Lifetime XP is permanent; weekly and monthly boards track their own periods.",
        inline: false
      },
      {
        name: "🌠 ASTRAL SELECTION & SIGILS",
        value: "Astral Selection keeps a private history of Sigil rewards chosen for you. Sigils are a separate currency from community XP. They can be earned through Realm activities such as riddles and Arcane Trials, then used in the Arcane Realm for spells, equipment, relics, cosmetics and familiar training.",
        inline: false
      }
    )
    .setFooter({ text: "Wizards of Ark • Your journey is recorded in the Realm" });

  const chambers = new EmbedBuilder()
    .setColor(0x35105C)
    .setTitle("📚 CHAMBERS, CALCULATORS & COMMUNITY FEATURES")
    .setDescription("Open **/realm** and select a chamber. Some features, such as riddles and the trader registry, are accessed from their public server posts or channels.")
    .addFields(
      {
        name: "🔮 ARCANE REALM — WIZARD ADVENTURE",
        value: "Create a Wizard, choose a class and build a separate RPG character. The Hall shows your Wizard, level, XP, HP, Mana and Sigil balance. The Armory equips armor, focuses, spells and relics; the Grand Sigil Exchange sells spells, armor, focuses, relics, potions and cosmetics. Enter turn-based **PvE creature Trials** or **PvP Wizard duels** using attacks, defense, focus, class specials, spells, potions and relics. The Chronicle follows a five-chapter story. Familiars can be collected, equipped, renamed and trained for passive battle perks. Rankings and the Arcane Codex explain classes, items, enemies and rules. This RPG progression is separate from community XP and ARK levels.",
        inline: false
      },
      {
        name: "🧮 RUNEBOUND — CREATURE PRICE CALCULATOR",
        value: "Search a creature by name or browse the approved WoA roster by **C, B, A, S or Legendary** tier. The calculator recognizes supported aliases and variants; it assigns the base creature's tier automatically. Choose Standard or **Tek (+4,000 points)**. Enter the six base stats — **Health, Stamina, Oxygen, Food, Weight and Melee** — then enter mutation points for those same six stats. Do not include Speed, imprint bonuses, manually added levels or the ancestry mutation counter. Each qualifying base stat is priced separately. Mutation points are totalled and must be entered in even steps. Add optional Other Fees for applicable rarity or Shiny charges. At **102+ mutation points**, the request is sent for Council approval rather than producing an automatic minimum.",
        inline: false
      },
      {
        name: "📖 RUNEBOUND — PRICING RATES & REQUESTS",
        value: "Creature tier minimums: **C 2,000 • B 4,000 • A 10,000 • S 15,000 • Legendary 20,000** points. Base-stat surcharges per stat: **0–49 free; 50–54 +813; 55–59 +1,625; 60–64 +3,250; 65–69 +4,875; 70–74 +6,500; 75–79 +8,125; 80+ +9,750**. Mutation surcharge by total: **0 free; 2–10 +650; 12–20 +1,625; 22–40 +3,250; 42–60 +6,500; 62–80 +9,750; 82–100 +13,000**. Use **Pricing Rates** and **Full Pricing Guide** for the complete rules. **My Pricing Requests** tracks 102+ mutation submissions and Council decisions.",
        inline: false
      },
      {
        name: "🏪 RUNEBOUND — FULL SHOP CALCULATOR",
        value: "Calculate minimum prices for **Weapons & Tools, Armour, Saddles, Potions, Creature Traits, Shiny Essences, Treasure, Progression items and Shiny Creatures**. Choose an item, its quantity and any applicable options. Quality-priced equipment uses the 25%, 50%, 75% or 100% price band; listed Cursed items can add their approved surcharge. Saddles require Standard or Tek type, armour and durability: the calculator enforces **124 Standard / 223.2 Tek armour** and **1,400 durability** caps. You can include extra material cost. Equipment quality bands are selected manually; the calculator does not automatically validate every weapon or armour stat. Blueprint sales and protected items are prohibited. Prices are minimums, not suggested maximums.",
        inline: false
      },
      {
        name: "🎟️ RITUAL CHAMBER — GIVEAWAYS",
        value: "View giveaways available to your account and use the controls on the giveaway post to enter or leave. Role-restricted offerings are only shown to eligible members. Players can submit a giveaway for Council review, check **My Giveaways**, and track prize delivery or confirm a win through **My Winnings** when those controls are available.",
        inline: false
      },
      {
        name: "🏆 EVENT HALL & 📜 HUNT BOARD",
        value: "Browse WoA gatherings, check the map/location and event time, and RSVP or leave using the event controls. Players can submit their own event for Council review and manage pending submissions. The Hunt Board shows active weekly bounty targets, required stats and any bonus objective; read the original bounty post for all proof and turn-in instructions.",
        inline: false
      },
      {
        name: "🧩 ARCANE RIDDLES",
        value: "When a riddle appears, read the challenge and use **Submit Answer**. If hints are offered, **Seek a Hint** reveals your personal progressive clue. The first correct answer claims the posted Sigil reward; the solved post records the answer and hunt results.",
        inline: false
      },
      {
        name: "🏅 LICENSED TRADER DIRECTORY",
        value: "Visit **#approved-traders** to browse the public trading registry. Licensed Traders are grouped under their shop or tribe affiliation, with independent merchants listed separately. The directory updates automatically when trader roles or member details change.",
        inline: false
      },
      {
        name: "✨ THE MYSTIC WANDERER & PRIVACY",
        value: "Mention the Wanderer in a Council-approved **summon channel** to receive this guide. In separately selected **spontaneous channels**, the Wanderer may occasionally join the conversation on its own. A normal @mention cannot open a private Discord panel, so use **/realm** for private interactive controls. Summon and spontaneous channels are configured independently by the Council.",
        inline: false
      }
    )
    .setFooter({ text: "The Realm awaits • Open /realm to begin" });

  return { embeds: [foundations, chambers], components: [] };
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
