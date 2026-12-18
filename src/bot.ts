import {
  ActivityType,
  ChannelType,
  Client,
  Events,
  GatewayIntentBits,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type APIEmbed,
  type ChatInputCommandInteraction,
} from "discord.js";
import type { Db } from "./db.ts";
import { latestPriceEmbeds } from "./embeds.ts";
import { log } from "./log.ts";
import type { Monitor } from "./monitor.ts";

const MAX_EMBEDS_PER_MESSAGE = 10;
/** Per-user wait between public /mvm replies outside the update channel. */
const MVM_COOLDOWN_MS = 60_000;
const UPDATE_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement] as const;
const REQUIRED_PERMISSIONS = {
  "View Channel": PermissionFlagsBits.ViewChannel,
  "Send Messages": PermissionFlagsBits.SendMessages,
  "Embed Links": PermissionFlagsBits.EmbedLinks,
};

const COMMANDS = [
  new SlashCommandBuilder()
    .setName("mvm")
    .setDescription("Latest recorded Tour of Duty Ticket prices on every platform"),
  new SlashCommandBuilder()
    .setName("setup")
    .setDescription("Choose the channel for Tour of Duty Ticket price updates")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .setContexts(InteractionContextType.Guild)
    .addChannelOption((option) =>
      option
        .setName("channel")
        .setDescription("Channel that receives price and stock changes")
        .setRequired(true)
        .addChannelTypes(...UPDATE_CHANNEL_TYPES),
    ),
].map((command) => command.toJSON());

export interface Bot {
  /** Posts to the update channel of every server that ran /setup. */
  notify(embeds: APIEmbed[]): Promise<void>;
}

/**
 * Answers from recorded prices only: the command never triggers a request to a platform.
 * In the server's update channel the reply is private and unlimited. Elsewhere it is public,
 * and each user waits MVM_COOLDOWN_MS between uses so the channel can't be flooded.
 */
async function handleMvm(
  interaction: ChatInputCommandInteraction,
  monitor: Monitor,
  db: Db,
  lastPublicUse: Map<string, number>,
) {
  const reply = { content: "**Tour of Duty Ticket**: latest recorded prices", embeds: latestPriceEmbeds(monitor) };
  const settings = interaction.guildId
    ? await db.guildSettings.findUnique({ where: { guildId: interaction.guildId } })
    : null;
  if (settings?.channelId === interaction.channelId) {
    await interaction.reply({ ...reply, flags: MessageFlags.Ephemeral });
    return;
  }

  const now = Date.now();
  const readyAt = (lastPublicUse.get(interaction.user.id) ?? 0) + MVM_COOLDOWN_MS;
  if (now < readyAt) {
    await interaction.reply({
      content: `You can use /mvm here again <t:${Math.ceil(readyAt / 1000)}:R>.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  for (const [userId, usedAt] of lastPublicUse) if (usedAt + MVM_COOLDOWN_MS <= now) lastPublicUse.delete(userId);
  lastPublicUse.set(interaction.user.id, now);
  await interaction.reply(reply);
}

async function handleSetup(interaction: ChatInputCommandInteraction, db: Db) {
  if (!interaction.inCachedGuild()) {
    await interaction.reply({ content: "Use /setup inside a server.", flags: MessageFlags.Ephemeral });
    return;
  }
  // Discord hides the command from members without Manage Channels, but server owners can override that,
  // so check the member's server-wide permissions (Administrator includes it).
  if (!interaction.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
    await interaction.reply({ content: "Only members with **Manage Channels** can use /setup.", flags: MessageFlags.Ephemeral });
    return;
  }
  const channel = interaction.options.getChannel("channel", true, [...UPDATE_CHANNEL_TYPES]);
  const permissions = channel.permissionsFor(interaction.guild.members.me!);
  const missing = Object.entries(REQUIRED_PERMISSIONS)
    .filter(([, flag]) => !permissions?.has(flag))
    .map(([name]) => name);
  if (missing.length > 0) {
    await interaction.reply({
      content: `I need ${missing.map((name) => `**${name}**`).join(", ")} in ${channel} first.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  await db.guildSettings.upsert({
    where: { guildId: interaction.guildId },
    create: { guildId: interaction.guildId, channelId: channel.id },
    update: { channelId: channel.id },
  });
  log(`[discord] guild ${interaction.guildId} set update channel ${channel.id}`);
  await interaction.reply({
    content: `Done. Tour of Duty Ticket price and stock changes will be posted in ${channel}.`,
    flags: MessageFlags.Ephemeral,
  });
}

export async function startBot(token: string, db: Db, monitor: Monitor): Promise<Bot> {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
    presence: { activities: [{ type: ActivityType.Custom, name: "Custom Status", state: "use /mvm to see current price" }] },
  });
  const lastPublicMvm = new Map<string, number>();

  client.once(Events.ClientReady, async (ready) => {
    await ready.application.commands.set(COMMANDS);
    log(`[discord] logged in as ${ready.user.tag}, in ${ready.guilds.cache.size} server(s)`);
  });

  client.on(Events.GuildDelete, async (guild) => {
    await db.guildSettings.deleteMany({ where: { guildId: guild.id } });
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    try {
      if (interaction.commandName === "mvm") await handleMvm(interaction, monitor, db, lastPublicMvm);
      else if (interaction.commandName === "setup") await handleSetup(interaction, db);
    } catch (error) {
      log(`[discord] /${interaction.commandName} failed: ${error}`);
      if (!interaction.replied) {
        await interaction.reply({ content: "Something went wrong.", flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  });

  await client.login(token);

  return {
    async notify(embeds) {
      const targets = await db.guildSettings.findMany();
      await Promise.all(
        targets.map(async ({ guildId, channelId }) => {
          try {
            const channel = await client.channels.fetch(channelId);
            if (!channel?.isSendable()) throw new Error("channel is missing or not a text channel");
            for (let i = 0; i < embeds.length; i += MAX_EMBEDS_PER_MESSAGE) {
              await channel.send({ embeds: embeds.slice(i, i + MAX_EMBEDS_PER_MESSAGE) });
            }
          } catch (error) {
            log(`[discord] guild ${guildId}: ${error}`);
          }
        }),
      );
    },
  };
}
