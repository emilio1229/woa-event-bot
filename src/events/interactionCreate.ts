import { Events, MessageFlags } from "discord.js";
import type { BotClient } from "../index.js";
import { dispatchEventButton, isEventRsvpButton } from "../interactions/buttons/index.js";
import { handleEventBountyManagement } from "../panels/eventBountyManagement.js";
import { handleCouncilPanel } from "../panels/councilPanel.js";
import { handleRealmPanel } from "../panels/realmPanel.js";
import { handleAstralSelectionPanel } from "../panels/astralSelectionPanel.js";
import { handleRiddleAnswerModal, handleRiddleInteraction, handleRiddlePanel } from "../panels/riddlePanel.js";
import { handleRiddleAutoControls } from "../panels/riddleAutoControls.js";
import { handleInteraction as handleLegacyInteraction } from "../interactionCreate.js";
import { logError } from "../utils/logger.js";
import { handleArcaneInteraction } from "../arcane/panel.js";
import { handleLicensedTraderDirectoryPage } from "../services/licensedTraderDirectoryService.js";

export function registerInteractionCreateHandler(client: BotClient) {
  client.on(Events.InteractionCreate, async interaction => {
    try {
      if (interaction.isChatInputCommand()) {
        const command = client.commands.get(interaction.commandName);

        if (!command) {
          return;
        }

        await command.execute(interaction);
        return;
      }

      // Mention-triggered Realm panels are public message replies because Discord
      // does not support ephemeral responses to MessageCreate events. Bind their
      // controls to the author of the original summon so nobody else can operate
      // or navigate another player's personal panel.
      if (
        interaction.isMessageComponent() &&
        interaction.message.author.id === client.user?.id &&
        (interaction.customId.startsWith("woa:realm:") || interaction.customId.startsWith("woa:arcane:")) &&
        interaction.message.reference?.messageId
      ) {
        const sourceChannel = interaction.channel;
        const sourceMessage = sourceChannel && "messages" in sourceChannel
          ? await sourceChannel.messages.fetch(interaction.message.reference.messageId).catch(() => null)
          : null;

        if (!sourceMessage || sourceMessage.mentions.users.has(client.user!.id) && sourceMessage.author.id !== interaction.user.id) {
          await interaction.reply({
            content: sourceMessage
              ? "🔒 This panel belongs to the player who summoned the Mystic Wanderer. Please summon your own private panel."
              : "⌛ This summon has expired. Please summon the Mystic Wanderer again.",
            flags: MessageFlags.Ephemeral
          });
          return;
        }
      }

      if (interaction.isButton() && interaction.customId.startsWith("woa:ltd:page:")) {
        if (await handleLicensedTraderDirectoryPage(interaction)) return;
      }

      // Riddle handlers must receive the interaction before any generic defer.
      // They use update(), showModal(), reply(), and editReply() themselves.
      // Pre-defering these interactions causes Discord to reject their response and
      // can make the generic riddle fallback report that the riddle is no longer active.
      if (interaction.isMessageComponent() && interaction.customId.startsWith("woa:riddle:")) {
        if (await handleRiddleAutoControls(interaction)) return;
        if (await handleRiddlePanel(interaction)) return;
        if (await handleRiddleInteraction(interaction)) return;
        return;
      }

      // Acknowledge Arcane component interactions immediately. Discord only gives
      // component interactions a short response window; database work happens after
      // this acknowledgement and the Arcane panel edits the original message.
      if (
        interaction.isMessageComponent() &&
        interaction.customId.startsWith("woa:arcane:") &&
        !(interaction.isButton() && (interaction.customId.split(":")[2] === "classconfirm" || interaction.customId === "woa:arcane:familiar:rename"))
      ) {
        await interaction.deferUpdate();
      }

      // Astral notifications belong to the private /realm panel and must be
      // handled before the general Realm navigation fallback.
      if (await handleAstralSelectionPanel(interaction)) return;

      // New WoA panel navigation is handled before the legacy interaction system.
      if (await handleRealmPanel(interaction)) return;

      // Event/Bounty management has its own consistent panel controls.
      // This runs before the main Council panel so the active-item selectors can
      // be used without adding any new slash commands.
      if (await handleEventBountyManagement(interaction)) return;

      if (await handleArcaneInteraction(interaction)) return;

      if (await handleRiddleAutoControls(interaction)) return;
      if (await handleRiddlePanel(interaction)) return;

      if (await handleRiddleInteraction(interaction)) return;

      if (interaction.isModalSubmit() && await handleRiddleAnswerModal(interaction)) return;

      if (await handleCouncilPanel(interaction)) return;

      if (interaction.isButton() && isEventRsvpButton(interaction.customId)) {
        await dispatchEventButton(interaction);
        return;
      }

      await handleLegacyInteraction(interaction);
    } catch (error) {
      logError("interaction handler error:", error, {
        interactionType: interaction.type,
        customId: interaction.isMessageComponent() || interaction.isModalSubmit() ? interaction.customId : null
      });

      if (!interaction.isRepliable() || interaction.replied) {
        return;
      }

      const errorNotice = {
        content: "❌ The arcane weave faltered while handling that interaction. Please try again.",
        flags: MessageFlags.Ephemeral as const
      };

      // Arcane components are deferred before their handlers run. If a handler
      // throws, send an ephemeral follow-up instead of silently leaving the
      // acknowledged interaction without useful feedback.
      if (interaction.deferred) {
        await interaction.followUp(errorNotice);
      } else {
        await interaction.reply(errorNotice);
      }
    }
  });
}
