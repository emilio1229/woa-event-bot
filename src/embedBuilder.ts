import { EmbedBuilder } from "discord.js";
import type { Raffle } from "./types/legacy.js";

export function buildActiveRaffleEmbed(raffle: Raffle, _participantNames: string[] = []) {
  const entryCount = (raffle.entries ?? []).length;

  return new EmbedBuilder()
    .setAuthor({ name: "✦ THE WIZARDS OF ARK  /  RITUAL CHAMBER" })
    .setTitle(`🔮 ${raffle.name}`)
    .setColor(0x35105C)
    .setDescription(
      [
        "A ritual has been cast. The circle hums with quiet power.",
        "",
        "**✨ Invocation**",
        `⟐ ${raffle.invocationText || "Ancient sigils awaken."}`,
        "",
        "**🎁 Prize**",
        `${raffle.prize}`,
        "",
        "**⏳ Ends At**",
        `<t:${Math.floor(raffle.endsAt / 1000)}:F>`
      ].join("\n")
    )
    .addFields(
      { name: "💠 Entries", value: `${entryCount}`, inline: true }
    )
    .setFooter({ text: "WIZARDS, WARLOCKS & WITCHES  ✦  THE RITUAL CHAMBER" })
    .setImage("attachment://woa_ritual_bg.png");
}

export function buildRaffleEmbed(raffle: Raffle, entryCount: number) {
  const embed = new EmbedBuilder()
    .setColor(0x542080)
    .setAuthor({ name: "✦ THE WIZARDS OF ARK  /  RITUAL CHAMBER" })
    .setTitle("🔮 Ritual Raffle")
    .addFields(
      { name: "🎁 Offering", value: `**${raffle.prize}**`, inline: false },
      { name: "🪄 Arcane Invocation", value: raffle.invocationText || "The sigils await a chosen role…", inline: false }
    );

  if (!raffle.ended) {
    embed.addFields(
      { name: "⏳ Ritual Ends", value: `<t:${Math.floor(raffle.endsAt / 1000)}:F>` },
      { name: "💠 The Bound", value: `${entryCount} ${entryCount === 1 ? "sigil" : "sigils"}` },
      { name: "🧙‍♂️ Invoked Role", value: raffle.tagRole ? `<@&${raffle.tagRole}>` : "None", inline: false }
    );
    embed.setFooter({ text: "THE WIZARDS OF ARK  ✦  OFFER YOUR SIGIL TO THE RITUAL" });
  }
  return embed;
}

export function buildRaffleEndedEmbed(raffle: Raffle, entryCount: number, winnerId: string | null = null) {
  if (winnerId) {
    return new EmbedBuilder()
      .setColor(0xD4AF62)
      .setAuthor({ name: "✦ THE WIZARDS OF ARK  /  RITUAL CHAMBER" })
      .setTitle("✨ A Champion Has Been Chosen ✨")
      .setDescription("The sigil storm erupts in arcane fury.")
      .addFields(
        { name: "👑 Winner", value: `<@${winnerId}>`, inline: false },
        { name: "📢 Ritual Role", value: raffle.tagRole ? `<@&${raffle.tagRole}>` : "None", inline: false },
        { name: "🎁 Prize", value: `**${raffle.prize}**`, inline: false },
        { name: "💠 The Bound", value: `${entryCount} ${entryCount === 1 ? "sigil" : "sigils"}`, inline: true }
      )
      .setFooter({ text: "The Wizards of Ark • Ascension Complete" })
      .setTimestamp();
  }
  return new EmbedBuilder()
    .setColor(0x35105C)
    .setAuthor({ name: "✦ THE WIZARDS OF ARK  /  RITUAL CHAMBER" })
    .setTitle("Ritual Concluded — No Champion")
    .setDescription("The ritual faded into the void; no winner could be chosen.")
    .addFields(
      { name: "🎁 Prize", value: `**${raffle.prize}**`, inline: false },
      { name: "💠 The Bound", value: `${entryCount} ${entryCount === 1 ? "sigil" : "sigils"}`, inline: true }
    )
    .setFooter({ text: "The Wizards of Ark" })
    .setTimestamp();
}
