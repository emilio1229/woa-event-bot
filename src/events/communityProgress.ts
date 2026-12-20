import { Events } from "discord.js";
import type { BotClient } from "../index.js";
import { archivePreviousMonthCommunityChampion, recordCommunityMessage, recordCommunityReaction } from "../services/communityProgressService.js";
import { logError } from "../utils/logger.js";

export function registerCommunityProgressHandlers(client: BotClient) {
  client.once(Events.ClientReady, () => {
    const archive = () => {
      void archivePreviousMonthCommunityChampion().catch(error => {
        logError("WoA monthly champion archive failed.", error);
      });
    };
    archive();
    setInterval(archive, 60 * 60 * 1000);
  });
  client.on(Events.MessageCreate, message => {
    if (!message.guildId || message.author.bot || message.webhookId) return;
    void recordCommunityMessage({
      id: message.id,
      guildId: message.guildId,
      userId: message.author.id,
      content: message.content,
      attachments: message.attachments.map(attachment => ({
        name: attachment.name ?? "attachment",
        size: attachment.size,
        contentType: attachment.contentType
      }))
    }).catch(error => {
      logError("WoA community XP message award failed.", error, {
        guildId: message.guildId,
        userId: message.author.id,
        messageId: message.id
      });
    });
  });

  client.on(Events.MessageReactionAdd, async (reaction, user) => {
    if (user.bot) return;
    try {
      if (reaction.partial) await reaction.fetch();
      const message = reaction.message.partial ? await reaction.message.fetch() : reaction.message;
      const guildId = message.guildId;
      const authorId = message.author?.id;
      if (!guildId || !authorId || message.author?.bot || authorId === user.id) return;
      await recordCommunityReaction({ guildId, userId: authorId, reactorId: user.id });
    } catch (error) {
      logError("WoA community reaction XP award failed.", error, {
        userId: user.id,
        messageId: reaction.message.id
      });
    }
  });
}
