import { EmbedBuilder, Events, PermissionFlagsBits } from "discord.js";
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
      "*Your guide to the Mystic Wanderer and the systems of the WoA Realm.*\n\n" +
      "**Start here:** Use **/realm** for your private, interactive Realm Portal. Only you can see and operate your panel. **/council** is reserved for authorized staff."
    )
    .addFields(
      { name: "🌌 THE REALM PORTAL", value: "Open your profile, XP statistics, achievements, rankings, Hall of Legends, member browser, Astral Selection, Arcane Realm, giveaways, hunts, events, Field Codex and RuneBound Merchant.", inline: false },
      { name: "💬 COMMUNITY XP & LEVELS", value: "Earn permanent lifetime XP through genuine participation. Per UTC day: first **25 messages = 5 XP each**; next **50 = 2 XP each**; further messages = **1 XP each**. An attachment adds **2 XP**. A reaction from another member gives the message author **1 XP**; self-reactions do not count, and each reactor can award that author only once per day. Bots and webhooks do not count. Weekly rankings roll over Monday UTC; monthly rankings at the start of each UTC month.", inline: false },
      { name: "👤 PROFILE, TITLES & ACHIEVEMENTS", value: "Your profile shows level, tier, lifetime/weekly/monthly XP, rank, title and recent activity. XP Statistics breaks down message and reaction XP. Unlock milestones at **100, 1k, 5k, 25k and 75k lifetime XP**, plus Levels **25, 50, 75 and 100**. Choose an unlocked display title; Browse Members opens public member profiles.", inline: false },
      { name: "🏆 RANKINGS & HALL OF LEGENDS", value: "Compare lifetime, monthly and weekly community rankings. The Hall records monthly champions and Level 100+ Eternal Legends. Lifetime XP is permanent; the other boards track their own periods.", inline: false },
      { name: "🌠 ASTRAL SELECTION & SIGILS", value: "Astral Selection keeps your private history of Sigil rewards. Sigils are separate from community XP. Earn them through Realm activities such as riddles and Arcane PvE Trials, then spend them in the Arcane Realm on spells, gear, relics, cosmetics and familiar training.", inline: false }
    )
    .setFooter({ text: "Wizards of Ark • Your journey is recorded in the Realm" });

  const chambers = new EmbedBuilder()
    .setColor(0x35105C)
    .setTitle("📚 CHAMBERS, CALCULATORS & COMMUNITY FEATURES")
    .setDescription("Open **/realm** and choose a chamber. Riddles and the trader registry are accessed through their public posts or channels.")
    .addFields(
      { name: "🔮 ARCANE REALM — WIZARD ADVENTURE", value: "Create a Wizard and choose a class. Your Hall shows level, XP, HP, Mana and Sigils. The Armory equips armor, focuses, spells and relics; the Grand Sigil Exchange offers spells, armor, focuses, relics, potions and cosmetics. Fight turn-based PvE creatures or challenge another Wizard in PvP using attacks, defense, focus, class specials, spells, potions and relics. The five-chapter Chronicle saves story progress. Collect, equip, rename and train Familiars for passive battle perks. Rankings and the Arcane Codex cover classes, items, enemies and rules. **This RPG progression is separate from community XP and ARK levels.**", inline: false },
      { name: "🧮 RUNEBOUND — CREATURE PRICE CALCULATOR", value: "Search a creature by name or browse the approved roster by **C, B, A, S or Legendary** tier. Supported aliases and variants are recognized; the base creature's tier is assigned automatically. Choose Standard or **Tek (+4,000)**. Enter **Health, Stamina, Oxygen, Food, Weight and Melee** base stats, then mutation points for those same six stats. Exclude Speed, imprint bonuses, manually added levels and the ancestry counter. Each qualifying base stat is priced separately. Mutation totals must be even. Add optional Other Fees for rarity/Shiny charges. At **102+ mutation points**, submit for Council approval instead of an automatic price.", inline: false },
      { name: "📖 RUNEBOUND — PRICING RATES & REQUESTS", value: "Tier minimums: **C 2,000 • B 4,000 • A 10,000 • S 15,000 • Legendary 20,000** points. Each base stat: **0–49 free; 50–54 +813; 55–59 +1,625; 60–64 +3,250; 65–69 +4,875; 70–74 +6,500; 75–79 +8,125; 80+ +9,750**. Mutation total: **0 free; 2–10 +650; 12–20 +1,625; 22–40 +3,250; 42–60 +6,500; 62–80 +9,750; 82–100 +13,000**. Open **Pricing Rates** and **Full Pricing Guide** for the rules; **My Pricing Requests** tracks Council decisions.", inline: false },
      { name: "🏪 RUNEBOUND — FULL SHOP CALCULATOR", value: "Price **Weapons & Tools, Armour, Saddles, Potions, Creature Traits, Shiny Essences, Treasure, Progression items and Shiny Creatures**. Select item, quantity and applicable options. Quality-priced gear uses a manual **25/50/75/100%** band; listed Cursed items add their surcharge. Saddles require Standard/Tek type, armour and durability; caps are **124 Standard / 223.2 Tek armour** and **1,400 durability**. Add material costs. Weapon/armour stat quality is not automatically validated. Blueprint sales and protected items are prohibited; prices are minimums.", inline: false },
      { name: "🎟️ RITUAL CHAMBER — GIVEAWAYS", value: "See giveaways available to you and use the post controls to enter or leave. Role-restricted offerings are only visible to eligible members. Submit a giveaway for Council review, check **My Giveaways**, and track delivery or confirm a win in **My Winnings** when applicable.", inline: false },
      { name: "🏆 EVENT HALL & 📜 HUNT BOARD", value: "Browse gatherings, check map/location and time, then RSVP or leave. Submit your own event for Council review and manage pending submissions. The Hunt Board lists weekly targets, required stats and bonus objectives; read the original bounty post for proof and turn-in rules.", inline: false },
      { name: "🧩 ARCANE RIDDLES", value: "Use **Submit Answer** on a live riddle. If offered, **Seek a Hint** reveals your progressive clue. The first correct answer claims the posted Sigil reward; the solved post records the answer and hunt results.", inline: false },
      { name: "🏅 LICENSED TRADER DIRECTORY", value: "Visit **#approved-traders** for the public registry. Licensed merchants are grouped by shop/tribe affiliation, with independent traders listed separately. The directory updates automatically when trader roles or member details change.", inline: false },
      { name: "✨ THE MYSTIC WANDERER", value: "Mention the bot in a Council-approved **summon channel** to receive this guide. In separately selected **spontaneous channels**, it may occasionally join conversation on its own. A mention cannot open a private Discord panel; use **/realm** for private controls. The two channel lists are configured independently.", inline: false }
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

      // Only server administrators may summon the Wanderer with a direct @mention.
      // The approved summon-channel list remains an additional gate.
      if (directlySummoned) {
        if (!message.member?.permissions.has(PermissionFlagsBits.Administrator)) return;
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
