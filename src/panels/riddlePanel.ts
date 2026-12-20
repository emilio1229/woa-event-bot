import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, WebhookClient, type Interaction, type ModalSubmitInteraction } from "discord.js";
import { riddleStore } from "../riddleStore.js";
import { sigilStore } from "../sigilStore.js";
import { generateArcaneRiddle } from "../services/riddleAiService.js";

export const RIDDLE_PREFIX = "woa:riddle";
const drafts = new Map<string, { guildId: string; channelId: string }>();
const aiDrafts = new Map<string, { guildId: string; channelId: string; question: string; answer: string; hint?: string; reward: number; notes: string }>();
type RiddleFeedbackSession = { applicationId: string; token: string; messageId: string; expiresAt: number };
const riddleFeedbackSessions = new Map<string, RiddleFeedbackSession>();

const wrongGuessReactions = [
  "🐸 The frog squints at your answer… then bursts into an uncontrollable giggle.",
  "🧙 The Wizard slowly lowers his spectacles. “That was your guess?”",
  "🔮 The crystal ball has gone cloudy. It refuses to be associated with that theory.",
  "🐉 A nearby dragon snorts smoke at your answer. Even it expected better.",
  "📜 The ancient scroll rejects your contribution and requests an apology.",
  "🧹 The enchanted broom has swept that answer straight into the rubbish.",
  "🦉 The familiar blinks twice, turns around, and pretends it heard nothing.",
  "✨ A tiny spark appears, considers your answer, and immediately extinguishes itself.",
  "🧌 The goblin accountant has filed that guess under “creative losses.”",
  "🪄 The spell fizzles. The wand would like to speak to your supervisor.",
  "🧙‍♂️ The Council has reviewed your answer. The Council is trying not to laugh.",
  "🐈‍⬛ The familiar knocked your answer off the table. It is not sorry."
];

function buildWrongGuessFeedback() {
  const reaction = wrongGuessReactions[Math.floor(Math.random() * wrongGuessReactions.length)];
  return "🔒 **THE RIDDLE REMAINS SEALED**\n\n" +
    "❌ The sigils reject that answer. Your guess has been recorded.\n" +
    reaction + "\n\n" +
    "*The Arcane Realm awaits a better theory…*";
}

async function sendOrUpdateWrongGuessFeedback(interaction: ModalSubmitInteraction, riddleId: string) {
  const key = riddleId + ":" + interaction.user.id;
  const existing = riddleFeedbackSessions.get(key);
  const content = buildWrongGuessFeedback();

  if (existing && existing.expiresAt > Date.now()) {
    const webhook = new WebhookClient({ id: existing.applicationId, token: existing.token });
    try {
      await webhook.editMessage(existing.messageId, { content });
      webhook.destroy();
      // This modal's deferred response was only an acknowledgement; keep the
      // original ephemeral feedback message as the one visible to the player.
      await interaction.deleteReply().catch(() => undefined);
      return;
    } catch {
      webhook.destroy();
      riddleFeedbackSessions.delete(key);
      // If the previous interaction token expired, fall back to this fresh
      // interaction's deferred ephemeral response instead of failing the guess.
    }
  } else if (existing) {
    riddleFeedbackSessions.delete(key);
  }

  await interaction.editReply({ content });
  const reply = await interaction.fetchReply();
  riddleFeedbackSessions.set(key, {
    applicationId: interaction.applicationId,
    token: interaction.token,
    messageId: reply.id,
    // Discord interaction tokens expire after 15 minutes; refresh slightly early.
    expiresAt: Date.now() + 14 * 60 * 1000
  });
}

const button = (label: string, id: string, style = ButtonStyle.Primary) => new ButtonBuilder().setLabel(label).setCustomId(id).setStyle(style);
const row = (...b: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().addComponents(b);
const back = () => button("◀ Council", "woa:council:home", ButtonStyle.Secondary);
const input = (id: string, label: string, placeholder: string, style: TextInputStyle, required = true, initialValue?: string) => { const field = new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(placeholder).setStyle(style).setRequired(required); if (initialValue?.length) field.setValue(initialValue.slice(0, 4000)); return new ActionRowBuilder<TextInputBuilder>().addComponents(field); };

function formatGuess(answer: string) {
  const clean = answer.trim().replace(/\s+/g, " ");
  return clean.length > 55 ? clean.slice(0, 52) + "..." : clean;
}

function parseHintSequence(hint?: string) {
  if (!hint?.trim()) return [];
  try {
    const parsed = JSON.parse(hint);
    if (Array.isArray(parsed) && parsed.every(item => typeof item === "string")) return parsed;
  } catch {
    // Older/manual riddles store a single plain-text hint.
  }
  return [hint.trim()];
}

function formatHintsForEditing(hint?: string) { return parseHintSequence(hint).join("\n"); }

function formatHintReview(hint?: string) {
  const hints = parseHintSequence(hint);
  return hints.length
    ? hints.map((item, index) => "Hint " + (index + 1) + ": " + item).join("\n")
    : "None";
}

async function buildLiveRiddleEmbed(riddleId: string) {
  const riddle = await riddleStore.getById(riddleId);
  if (!riddle) return undefined;
  const [guesses, stats] = await Promise.all([
    riddleStore.getRecentGuesses(riddleId, 6),
    riddleStore.getStats(riddleId)
  ]);
  const embed = new EmbedBuilder()
    .setColor(0x35105C)
    .setAuthor({ name: "✦ THE WIZARDS OF ARK  /  ARCANE SCRIBE" })
    .setTitle("🧩 THE ARCANE RIDDLE")
    
    .setDescription(riddle.question)
    .addFields(
      { name: "💠 Reward", value: riddle.reward + " Sigils", inline: true },
      { name: "📊 Hunt", value: stats.attempts + " guesses • " + stats.participants + " wizards", inline: true },
      { name: "📜 Recent Guesses", value: guesses.length ? guesses.map(g => "🧙 <@" + g.userId + "> — *" + formatGuess(g.answer) + "* ❌").join("\n") : "No guesses yet. The hunt is yours to begin." }
    )
    .setFooter({ text: "The first correct answer claims the reward." });
  return embed;
}

function solvedEmbed(riddle: Awaited<ReturnType<typeof riddleStore.getById>>, winnerId: string, attempts: number, participants: number, solveSeconds: number, guesses: Awaited<ReturnType<typeof riddleStore.getRecentGuesses>>) {
  if (!riddle) return undefined;
  const duration = solveSeconds < 60 ? solveSeconds + "s" : Math.floor(solveSeconds / 60) + "m " + (solveSeconds % 60) + "s";
  const finalGuesses = guesses.length
    ? guesses.map(g => "🧙 <@" + g.userId + "> — *" + formatGuess(g.answer) + "* " + (g.correct ? "✅" : "❌")).join("\n")
    : "No guesses recorded.";
  return new EmbedBuilder()
    .setColor(0xFFD700)
    .setAuthor({ name: "✦ THE WIZARDS OF ARK  /  ARCANE SCRIBE" })
    .setTitle("✨ THE RIDDLE HAS BEEN BROKEN ✨")
    
    .setDescription(riddle.question)
    .addFields(
      { name: "🔮 Answer", value: "**" + riddle.answer + "**", inline: true },
      { name: "👑 Riddlebreaker", value: "<@" + winnerId + ">", inline: true },
      { name: "💠 Reward", value: riddle.reward + " Sigils", inline: true },
      { name: "🎁 Award Status", value: "<@" + winnerId + "> has been awarded " + riddle.reward + " Sigils.", inline: true },
      { name: "📊 Hunt Results", value: attempts + " guesses • " + participants + " wizards • solved in " + duration },
      { name: "📜 Final Guesses", value: finalGuesses }
    )
    .setFooter({ text: "The arcane seal has closed." });
}

function buildActiveRiddlesEmbed(riddles: Awaited<ReturnType<typeof riddleStore.getActiveRiddles>>) {
  const embed = new EmbedBuilder()
    .setColor(0x35105C)
    .setAuthor({ name: "✦ THE WIZARDS OF ARK  /  ARCANE SCRIBE" })
    .setTitle("📋 ACTIVE ARCANE RIDDLES")
    
    .setDescription(riddles.length
      ? "These riddles are currently live. End one here if it needs to be closed before posting another."
      : "There are no active riddles in this server.");

  for (const riddle of riddles.slice(0, 5)) {
    embed.addFields({
      name: "🧩 " + riddle.id.slice(0, 8) + " • " + riddle.reward + " Sigils",
      value: "<#" + riddle.channelId + ">\n" + riddle.question.slice(0, 700) + (riddle.question.length > 700 ? "…" : ""),
      inline: false
    });
  }

  return embed;
}

export function buildRiddlePanel() {
  const scribe = new EmbedBuilder()
    .setColor(0x35105C)
    .setAuthor({ name: "✦ WIZARDS, WARLOCKS & WITCHES  /  THE ARCANE SCRIBE" })
    .setTitle("🗝️ THE RIDDLE CHAMBER")
    .setDescription("*Every secret leaves a trace. Every answer must be earned.*\n\nThe Arcane Scribe preserves the Realm's riddles. Inscribe an original challenge or summon the Scribe to weave a draft for Council review. The first Wizard to solve a live riddle claims its Sigil reward.")
    .setImage("https://raw.githubusercontent.com/emilio1229/The-Mystic-Wanderer/main/assets/Riddles.png")
    .addFields(
      { name: "✧ INSCRIBE", value: "Create and publish a riddle with its answer, hint path and reward.", inline: true },
      { name: "✧ SUMMON THE SCRIBE", value: "Generate a draft with AI, then review it privately before publishing.", inline: true },
      { name: "✧ LIVE SEALS", value: "Inspect active riddles, close an old challenge or repost the current one.", inline: true }
    ).setFooter({ text: "THE ARCANE SCRIBE  ✦  LET THE WISEST WIZARD PREVAIL" });
  return { embeds: [scribe], components: [
    row(button("✨ Inscribe a Riddle", RIDDLE_PREFIX + ":start"), button("🧠 Summon the Scribe", RIDDLE_PREFIX + ":ai")),
    row(button("📜 Active Seals", RIDDLE_PREFIX + ":active"), button("📣 Repost Live Riddle", RIDDLE_PREFIX + ":repost", ButtonStyle.Success)),
    row(button("⚙️ Automatic Riddle Controls", "woa:riddle:auto:open", ButtonStyle.Secondary)),
    row(back())
  ] };
}

function buildAiReview(draft: { question: string; answer: string; hint?: string; reward: number; notes: string }) {
  const embed = new EmbedBuilder()
    .setColor(0x7B2CBF)
    .setTitle("🧠 ARCANE SCRIBE — PRIVATE REVIEW")
    .setDescription(draft.question)
    .addFields(
      { name: "🔮 Answer", value: "**" + draft.answer + "**", inline: true },
      { name: "💠 Reward", value: draft.reward + " Sigils", inline: true },
      { name: "💡 Hint Path", value: formatHintReview(draft.hint), inline: false },
      { name: "🧙 Scribe Notes", value: draft.notes || "No notes." }
    )
    .setFooter({ text: "NOT POSTED • Review before publishing" });
  return {
    content: "🛡️ **Admin Review Only** — this riddle has not been posted.",
    embeds: [embed],
    components: [
      row(button("✅ Approve & Post", RIDDLE_PREFIX + ":ai:approve"), button("🔄 Generate Another", RIDDLE_PREFIX + ":ai:regenerate"), button("✏️ Edit", RIDDLE_PREFIX + ":ai:edit", ButtonStyle.Secondary)),
      row(button("❌ Cancel", RIDDLE_PREFIX + ":ai:cancel", ButtonStyle.Danger))
    ]
  };
}

async function postRiddle(interaction: Interaction, draft: { guildId: string; channelId: string; question: string; answer: string; hint?: string; reward: number }) {
  if (!interaction.isRepliable()) return false;
  const active = await riddleStore.getActive(draft.guildId);
  if (active) {
    // A failed publish can leave an orphaned active database row with no
    // Discord message. It should never block the next riddle.
    if (!active.messageId) {
      await riddleStore.end(active.id);
    } else {
      const activeRiddles = await riddleStore.getActiveRiddles(draft.guildId);
      const managerRows = activeRiddles.slice(0, 5).map(riddle =>
        row(button("🛑 End " + riddle.id.slice(0, 8), RIDDLE_PREFIX + ":active:end:" + riddle.id, ButtonStyle.Danger))
      );

      await interaction.reply({
        content: "❌ There is already an active riddle. You can close it directly below.",
        embeds: [buildActiveRiddlesEmbed(activeRiddles)],
        components: [
          ...managerRows,
          row(button("🔄 Refresh Active Riddles", RIDDLE_PREFIX + ":active"), back())
        ],
        ephemeral: true
      });
      return false;
    }
  }
  const channel = await interaction.client.channels.fetch(draft.channelId).catch(() => null);
  if (!channel || !channel.isSendable()) {
    await interaction.reply({ content: "❌ The selected riddle channel cannot receive messages.", ephemeral: true });
    return false;
  }
  const riddle = await riddleStore.create({ guildId: draft.guildId, channelId: draft.channelId, question: draft.question, answer: draft.answer, hint: draft.hint || undefined, reward: draft.reward });
  const embed = await buildLiveRiddleEmbed(riddle.id);
  const buttons = [button("🗝️ Submit Answer", RIDDLE_PREFIX + ":answer:" + riddle.id)];
  if (riddle.hint) buttons.push(button("💡 Seek a Hint", RIDDLE_PREFIX + ":hint:" + riddle.id, ButtonStyle.Secondary));
  try {
    const message = await channel.send({ embeds: [embed!], components: [row(...buttons)] });
    await riddleStore.setMessageId(riddle.id, message.id);
    return true;
  } catch (error) {
    // Never leave a database riddle active when Discord rejected the publish.
    await riddleStore.end(riddle.id);
    throw error;
  }
}

export async function handleRiddlePanel(interaction: Interaction): Promise<boolean> {
  if (!interaction.isButton() && !interaction.isChannelSelectMenu() && !interaction.isModalSubmit()) return false;
  if (!interaction.customId.startsWith(RIDDLE_PREFIX + ":")) return false;
  if (interaction.isButton() && interaction.customId === RIDDLE_PREFIX + ":repost") {
    const guildId = interaction.guildId;
    if (!guildId) {
      await interaction.reply({ content: "❌ Active riddles can only be refreshed inside a server.", ephemeral: true });
      return true;
    }

    const riddle = await riddleStore.getActive(guildId);
    if (!riddle) {
      await interaction.reply({ content: "🕯️ There is no active riddle to refresh right now.", ephemeral: true });
      return true;
    }

    const channel = await interaction.client.channels.fetch(riddle.channelId).catch(() => null);
    if (!channel || !channel.isSendable()) {
      await interaction.reply({ content: "❌ I cannot send messages to the active riddle's channel.", ephemeral: true });
      return true;
    }

    const embed = await buildLiveRiddleEmbed(riddle.id);
    if (!embed) {
      await interaction.reply({ content: "❌ I could not load the active riddle. Please refresh and try again.", ephemeral: true });
      return true;
    }

    // Replace the old Discord post with a fresh one so it returns to the bottom
    // of chat. The riddle record and all guesses/entries remain untouched.
    const buttons = [button("🗝️ Submit Answer", RIDDLE_PREFIX + ":answer:" + riddle.id)];
    if (riddle.hint) buttons.push(button("💡 Seek a Hint", RIDDLE_PREFIX + ":hint:" + riddle.id, ButtonStyle.Secondary));

    try {
      const refreshed = await channel.send({ embeds: [embed], components: [row(...buttons)] });
      await riddleStore.setMessageId(riddle.id, refreshed.id);

      // Only remove the previous canonical post after the replacement is live
      // and the database points to it, so the active riddle is never left blank.
      if (riddle.messageId && riddle.messageId !== refreshed.id && "messages" in channel) {
        const previous = await channel.messages.fetch(riddle.messageId).catch(() => null);
        if (previous) await previous.delete().catch(() => undefined);
      }

      await interaction.reply({
        content: "✅ Refreshed the active riddle in <#" + riddle.channelId + ">. All entries, guesses, and progress have been preserved.",
        ephemeral: true
      });
    } catch (error) {
      await interaction.reply({ content: "❌ I couldn't refresh the riddle: " + (error instanceof Error ? error.message : "Unknown error"), ephemeral: true });
    }
    return true;
  }

  if (interaction.isButton() && interaction.customId === RIDDLE_PREFIX + ":active") {
    const guildId = interaction.guildId;
    if (!guildId) {
      await interaction.reply({ content: "❌ Active riddles can only be managed inside a server.", ephemeral: true });
      return true;
    }

    const riddles = await riddleStore.getActiveRiddles(guildId);
    const components = riddles.slice(0, 5).map(riddle =>
      row(button("🛑 End " + riddle.id.slice(0, 8), RIDDLE_PREFIX + ":active:end:" + riddle.id, ButtonStyle.Danger))
    );

    await interaction.update({
      embeds: [buildActiveRiddlesEmbed(riddles)],
      components: [
        ...components,
        row(button("🔄 Refresh", RIDDLE_PREFIX + ":active"), back())
      ]
    });
    return true;
  }

  if (interaction.isButton() && interaction.customId.startsWith(RIDDLE_PREFIX + ":active:end:")) {
    const guildId = interaction.guildId;
    const id = interaction.customId.slice((RIDDLE_PREFIX + ":active:end:").length);
    const riddle = await riddleStore.getById(id);

    if (!guildId || !riddle || riddle.guildId !== guildId || !riddle.active) {
      await interaction.reply({ content: "🕯️ That riddle is already closed or no longer exists.", ephemeral: true });
      return true;
    }

    await riddleStore.end(id);

    if (riddle.messageId) {
      const channel = await interaction.client.channels.fetch(riddle.channelId).catch(() => null);
      if (channel && "messages" in channel) {
        const message = await channel.messages.fetch(riddle.messageId).catch(() => null);
        if (message) {
          const closedEmbed = new EmbedBuilder()
            .setColor(0x666666)
            .setTitle("🕯️ THE ARCANE RIDDLE HAS CLOSED")
            .setDescription(riddle.question)
            .addFields({ name: "🔮 Answer", value: "**" + riddle.answer + "**" })
            .setFooter({ text: "This riddle was closed by the Council." });
          await message.edit({ embeds: [closedEmbed], components: [] }).catch(() => undefined);
        }
      }
    }

    const remaining = await riddleStore.getActiveRiddles(guildId);
    await interaction.update({
      embeds: [buildActiveRiddlesEmbed(remaining)],
      components: [
        ...remaining.slice(0, 5).map(item =>
          row(button("🛑 End " + item.id.slice(0, 8), RIDDLE_PREFIX + ":active:end:" + item.id, ButtonStyle.Danger))
        ),
        row(button("🔄 Refresh", RIDDLE_PREFIX + ":active"), back())
      ]
    });
    return true;
  }

  if (interaction.isButton() && (interaction.customId === RIDDLE_PREFIX + ":start" || interaction.customId === RIDDLE_PREFIX + ":ai")) {
    const mode = interaction.customId.endsWith(":ai") ? "ai" : "manual";
    const menu = new ChannelSelectMenuBuilder().setCustomId(RIDDLE_PREFIX + ":channel:" + mode).setPlaceholder("Choose the riddle channel").setMinValues(1).setMaxValues(1).setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
    await interaction.update({ embeds: [new EmbedBuilder().setTitle(mode === "ai" ? "🧠 AI Riddle Channel" : "🧩 Riddle Channel").setDescription(mode === "ai" ? "Choose where the approved riddle will eventually be posted. Nothing is posted yet." : "Choose where to post the riddle.")], components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(menu), row(back())] });
    return true;
  }
  if (interaction.isChannelSelectMenu() && interaction.customId.startsWith(RIDDLE_PREFIX + ":channel:")) {
    const mode = interaction.customId.endsWith(":ai") ? "ai" : "manual";
    const guildId = interaction.guildId ?? "";
    const channelId = interaction.values[0];
    if (mode === "ai") {
      if (!guildId) { await interaction.reply({ content: "❌ AI riddles can only be created inside a server.", ephemeral: true }); return true; }
      // Generating an AI riddle is only a draft operation. Do not block the
      // scribe here because an existing live riddle does not prevent an admin
      // from preparing the next one. The active-riddle check belongs in
      // postRiddle(), immediately before publishing.
      const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isSendable()) { await interaction.reply({ content: "❌ That channel cannot receive messages from the bot.", ephemeral: true }); return true; }
      await interaction.update({ content: "🧠 The Arcane Scribe is weaving a riddle for review…", embeds: [], components: [] });
      try {
        const generated = await generateArcaneRiddle();
        aiDrafts.set(interaction.user.id, { guildId, channelId, ...generated });
        await interaction.editReply(buildAiReview(generated));
      } catch (error) {
        await interaction.editReply({ content: "❌ The Arcane Scribe failed to create a riddle: " + (error instanceof Error ? error.message : "Unknown error"), embeds: [], components: [row(back())] });
      }
      return true;
    }
    drafts.set(interaction.user.id, { guildId, channelId });
    const modal = new ModalBuilder().setCustomId(RIDDLE_PREFIX + ":modal:" + interaction.user.id).setTitle("Inscribe Arcane Riddle");
    modal.addComponents(input("question","Riddle","Write the riddle",TextInputStyle.Paragraph), input("answer","Answer","Correct answer",TextInputStyle.Short), input("reward","Sigil reward","Example: 10",TextInputStyle.Short), input("hint","Optional hint","Leave blank if none",TextInputStyle.Paragraph,false));
    await interaction.showModal(modal); return true;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith(RIDDLE_PREFIX + ":modal:")) {
    const draft = drafts.get(interaction.user.id);
    if (!draft) { await interaction.reply({ content: "❌ That riddle draft expired.", ephemeral: true }); return true; }
    const question = interaction.fields.getTextInputValue("question").trim();
    const answer = interaction.fields.getTextInputValue("answer").trim();
    const reward = Number.parseInt(interaction.fields.getTextInputValue("reward").trim(), 10);
    const hint = interaction.fields.getTextInputValue("hint").trim();
    if (!question || !answer || !Number.isInteger(reward) || reward < 1 || reward > 10000) { await interaction.reply({ content: "❌ Enter a riddle, answer, and reward from 1–10,000.", ephemeral: true }); return true; }
    const posted = await postRiddle(interaction, { ...draft, question, answer, hint: hint || undefined, reward });
    if (posted) {
      drafts.delete(interaction.user.id);
      await interaction.reply({ content: "✅ The riddle has been inscribed in <#" + draft.channelId + ">.", ephemeral: true });
    }
    return true;
  }

  if (interaction.isButton() && interaction.customId === RIDDLE_PREFIX + ":ai:approve") {
    const draft = aiDrafts.get(interaction.user.id);
    if (!draft) { await interaction.reply({ content: "❌ That AI riddle review expired.", ephemeral: true }); return true; }
    const posted = await postRiddle(interaction, draft);
    if (posted) {
      aiDrafts.delete(interaction.user.id);
      await interaction.update({ content: "✅ Approved and posted in <#" + draft.channelId + ">.", embeds: [], components: [] });
    }
    return true;
  }
  if (interaction.isButton() && interaction.customId === RIDDLE_PREFIX + ":ai:regenerate") {
    const draft = aiDrafts.get(interaction.user.id);
    if (!draft) { await interaction.reply({ content: "❌ That AI riddle review expired.", ephemeral: true }); return true; }
    await interaction.update({ content: "🧠 The Arcane Scribe is weaving another riddle…", embeds: [], components: [] });
    try {
      const generated = await generateArcaneRiddle();
      aiDrafts.set(interaction.user.id, { ...draft, ...generated });
      await interaction.editReply(buildAiReview(generated));
    } catch (error) {
      await interaction.editReply({ content: "❌ The Arcane Scribe failed: " + (error instanceof Error ? error.message : "Unknown error"), embeds: [], components: [row(back())] });
    }
    return true;
  }
  if (interaction.isButton() && interaction.customId === RIDDLE_PREFIX + ":ai:edit") {
    const draft = aiDrafts.get(interaction.user.id);
    if (!draft) { await interaction.reply({ content: "❌ That AI riddle review expired.", ephemeral: true }); return true; }
    const modal = new ModalBuilder().setCustomId(RIDDLE_PREFIX + ":ai:editModal:" + interaction.user.id).setTitle("Edit AI Riddle");
    modal.addComponents(input("question","Riddle","Edit only what you want to change",TextInputStyle.Paragraph,true,draft.question), input("answer","Answer","Leave unchanged to keep this answer",TextInputStyle.Short,true,draft.answer), input("reward","Sigil reward","Leave unchanged to keep this reward",TextInputStyle.Short,true,String(draft.reward)), input("hint","Hint path","One hint per line; leave blank for none",TextInputStyle.Paragraph,false,formatHintsForEditing(draft.hint)));
    await interaction.showModal(modal);
    return true;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith(RIDDLE_PREFIX + ":ai:editModal:")) {
    const draft = aiDrafts.get(interaction.user.id);
    if (!draft) { await interaction.reply({ content: "❌ That AI riddle review expired.", ephemeral: true }); return true; }
    const question = interaction.fields.getTextInputValue("question").trim();
    const answer = interaction.fields.getTextInputValue("answer").trim();
    const reward = Number.parseInt(interaction.fields.getTextInputValue("reward").trim(), 10);
    const hintText = interaction.fields.getTextInputValue("hint").trim();
    if (!question || !answer || !Number.isInteger(reward) || reward < 1 || reward > 10000) { await interaction.reply({ content: "❌ Enter a riddle, answer, and reward from 1–10,000.", ephemeral: true }); return true; }
    const hintLines = hintText.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const hint = hintLines.length > 1 ? JSON.stringify(hintLines) : (hintLines[0] || undefined);
    const updated = { ...draft, question, answer, reward, hint };
    aiDrafts.set(interaction.user.id, updated);
    await interaction.reply({ ...buildAiReview(updated), ephemeral: true });
    return true;
  }
  if (interaction.isButton() && interaction.customId === RIDDLE_PREFIX + ":ai:cancel") {
    aiDrafts.delete(interaction.user.id);
    await interaction.update({ content: "🕯️ AI riddle discarded. Nothing was posted.", embeds: [], components: [row(back())] });
    return true;
  }
  return false;
}

export async function handleRiddleInteraction(interaction: Interaction): Promise<boolean> {
  if (!interaction.isButton() || !interaction.customId.startsWith(RIDDLE_PREFIX + ":")) return false;
  const parts = interaction.customId.split(":"); const action = parts[2]; const id = parts[3];
  if (action === "history" && id) {
    const guesses = await riddleStore.getAllGuesses(id);
    if (!guesses.length) { await interaction.reply({ content: "📜 No guesses were recorded for this riddle.", ephemeral: true }); return true; }
    const lines = guesses.map((g, i) => (i + 1) + ". <@" + g.userId + "> — " + formatGuess(g.answer) + " " + (g.correct ? "✅" : "❌"));
    let content = "📜 **Full Guess History**\n\n" + lines.join("\n");
    if (content.length > 1900) content = content.slice(0, 1897) + "...";
    await interaction.reply({ content, ephemeral: true });
    return true;
  }
  const riddle = id ? await riddleStore.getById(id) : undefined;
  if (action === "hint") {
    if (!riddle?.active || !riddle.hint) {
      await interaction.reply({ content: "🕯️ The hint has faded.", ephemeral: true });
      return true;
    }
    const hints = parseHintSequence(riddle.hint);
    // Hint progress belongs to each wizard, not the whole riddle. Only that
    // player's incorrect guesses unlock clues; another player's guesses never
    // reveal hints on their behalf.
    const guesses = await riddleStore.getAllGuesses(riddle.id);
    const personalAttempts = guesses.filter(guess => guess.userId === interaction.user.id && !guess.correct).length;
    const unlockedCount = Math.min(personalAttempts, hints.length);

    if (unlockedCount === 0) {
      await interaction.reply({
        content: "🔒 **Your hints remain sealed.** Submit a guess first to unlock Hint 1.",
        ephemeral: true
      });
      return true;
    }

    const unlockedHints = hints.slice(0, unlockedCount)
      .map((hint, index) => "**Hint " + (index + 1) + "/" + hints.length + ":** " + hint)
      .join("\n\n");
    const progress = unlockedCount < hints.length
      ? "\n\n*You have unlocked " + unlockedCount + " of " + hints.length + " hints. Each additional incorrect guess unlocks the next clue.*"
      : "\n\n✨ *All " + hints.length + " arcane hints are now yours to read.*";
    await interaction.reply({
      content: "💡 **YOUR ARCANE HINTS — " + unlockedCount + "/" + hints.length + " UNLOCKED**\n\n" + unlockedHints + progress,
      ephemeral: true
    });
    return true;
  }
  if (action === "answer") {
    if (!riddle?.active) {
      await interaction.reply({ content: "🕯️ That riddle is no longer active.", ephemeral: true });
      return true;
    }
    const modal = new ModalBuilder().setCustomId(RIDDLE_PREFIX + ":answerModal:" + riddle.id).setTitle("Answer the Arcane Riddle");
    modal.addComponents(input("answer","Your answer","Speak your answer",TextInputStyle.Short));
    await interaction.showModal(modal);
    return true;
  }

  // Only handle known riddle buttons here. Channel selects, AI controls, and
  // other riddle panel interactions are handled by handleRiddlePanel().
  return false;
}

export async function handleRiddleAnswerModal(interaction: ModalSubmitInteraction): Promise<boolean> {
  if (!interaction.customId.startsWith(RIDDLE_PREFIX + ":answerModal:")) return false;
  const id = interaction.customId.slice((RIDDLE_PREFIX + ":answerModal:").length);
  const riddle = await riddleStore.getById(id);
  if (!riddle?.active) { await interaction.reply({ content:"🕯️ Another wizard has already claimed this riddle.", ephemeral:true }); return true; }

  // Acknowledge immediately: database writes and refreshing the public embed can exceed Discord's 3-second response window.
  await interaction.deferReply({ ephemeral: true });
  const result = await riddleStore.submitAnswer(id, interaction.fields.getTextInputValue("answer"), interaction.user.id);
  if (result === "wrong") {
    const updated = await buildLiveRiddleEmbed(id);
    if (updated && riddle.messageId) {
      const channel = await interaction.client.channels.fetch(riddle.channelId).catch(() => null);
      if (channel && "messages" in channel) {
        const message = await channel.messages.fetch(riddle.messageId).catch(() => null);
        if (message) await message.edit({ embeds:[updated] }).catch(() => undefined);
      }
    }
    await sendOrUpdateWrongGuessFeedback(interaction, id); return true;
  }

  if (result !== "correct" || !interaction.guildId) { await interaction.editReply({ content:"🕯️ Another wizard has already claimed this riddle." }); return true; }

  riddleFeedbackSessions.delete(id + ":" + interaction.user.id);
  const user = await sigilStore.awardSigils(interaction.guildId, interaction.user.id, riddle.reward, "Solved Arcane Riddle: " + riddle.id);
  const [stats, guesses] = await Promise.all([riddleStore.getStats(id), riddleStore.getRecentGuesses(id, 6)]);
  const solveSeconds = Math.max(0, Math.floor((Date.now() - riddle.createdAt.getTime()) / 1000));
  const embed = solvedEmbed(riddle, interaction.user.id, stats.attempts, stats.participants, solveSeconds, guesses);

  if (riddle.messageId) {
    const channel = await interaction.client.channels.fetch(riddle.channelId).catch(() => null);
    if (channel && "messages" in channel) {
      const message = await channel.messages.fetch(riddle.messageId).catch(() => null);
      if (message) await message.edit({ embeds:[embed!], components:[row(button("📜 View Full Guess History", RIDDLE_PREFIX + ":history:" + riddle.id, ButtonStyle.Secondary))] }).catch(() => undefined);
    }
  }
  const awardNotice = "✨ The sigils recognize you, Riddlebreaker! **" + riddle.reward + " Sigils have been awarded** to your account. Your new balance is **" + user.balance + " Sigils**.";
  await interaction.editReply({ content: awardNotice });
  // The ephemeral confirmation always reaches the winner; send a DM as a second
  // receipt when their privacy settings allow messages from the bot.
  await interaction.user.send({ content: "🏆 **The Wizards of Ark — Riddle Reward**\nYou solved the Arcane Riddle and have been awarded **" + riddle.reward + " Sigils**.\nYour new balance is **" + user.balance + " Sigils**." }).catch(() => undefined);
  return true;
}
