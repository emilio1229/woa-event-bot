import { Events } from "discord.js";
import type { BotClient } from "../index.js";
import { recordCommunityMessage } from "../services/communityProgressService.js";
import { logError } from "../utils/logger.js";

export function registerCommunityProgressHandlers(client: BotClient) {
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
}
