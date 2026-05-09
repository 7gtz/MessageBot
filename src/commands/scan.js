const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ComponentType,
} = require('discord.js');
const { resolveChannels, scanChannel } = require('../utils/purgeEngine');
const {
  confirmationEmbed,
  progressEmbed,
  summaryEmbed,
  cancelledEmbed,
  errorEmbed,
} = require('../utils/embeds');
const { MAX_MESSAGE_LIMIT, CONFIRMATION_TIMEOUT_MS } = require('../config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('scan')
    .setDescription('Preview/count messages that would be deleted (dry run — no deletion)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false)
    .addUserOption((opt) =>
      opt.setName('user').setDescription('Target user whose messages to count').setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName('keyword').setDescription('Only count messages containing this keyword (case-insensitive)')
    )
    .addStringOption((opt) =>
      opt.setName('after').setDescription('Only count messages after this date (YYYY-MM-DD)')
    )
    .addStringOption((opt) =>
      opt.setName('before').setDescription('Only count messages before this date (YYYY-MM-DD)')
    )
    .addChannelOption((opt) =>
      opt
        .setName('channel1')
        .setDescription('First channel to target (defaults to all text channels)')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    )
    .addChannelOption((opt) =>
      opt
        .setName('channel2')
        .setDescription('Second channel to target')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    )
    .addChannelOption((opt) =>
      opt
        .setName('channel3')
        .setDescription('Third channel to target')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    )
    .addIntegerOption((opt) =>
      opt
        .setName('limit')
        .setDescription('Max number of messages to count (default: no limit)')
        .setMinValue(1)
        .setMaxValue(MAX_MESSAGE_LIMIT)
    ),

  async execute(interaction) {

    const targetUser = interaction.options.getUser('user');
    const keyword = interaction.options.getString('keyword') || null;
    const afterStr = interaction.options.getString('after') || null;
    const beforeStr = interaction.options.getString('before') || null;
    const limit = interaction.options.getInteger('limit') || null;


    const specifiedChannels = [];
    const seenChannels = new Set();
    for (const key of ['channel1', 'channel2', 'channel3']) {
      const ch = interaction.options.getChannel(key);
      if (ch && !seenChannels.has(ch.id)) {
        specifiedChannels.push(ch);
        seenChannels.add(ch.id);
      }
    }


    let after = null;
    let before = null;

    if (afterStr) {
      after = parseDate(afterStr);
      if (!after) {
        return interaction.reply({
          embeds: [errorEmbed('Invalid `after` date. Use format `YYYY-MM-DD`.')],
          flags: 64,
        });
      }
    }

    if (beforeStr) {
      before = parseDate(beforeStr, true);
      if (!before) {
        return interaction.reply({
          embeds: [errorEmbed('Invalid `before` date. Use format `YYYY-MM-DD`.')],
          flags: 64,
        });
      }
    }

    if (after && before && after > before) {
      return interaction.reply({
        embeds: [errorEmbed('`after` date must be before `before` date.')],
        flags: 64,
      });
    }


    const channels = resolveChannels(interaction.guild, specifiedChannels);
    if (channels.length === 0) {
      return interaction.reply({
        embeds: [errorEmbed('No accessible text channels found.')],
        flags: 64,
      });
    }

    const channelNames = channels.map((ch) => `#${ch.name}`);

    // confirmation
    const { embed, row } = confirmationEmbed({
      action: 'scan',
      targetUser,
      keyword,
      after: afterStr,
      before: beforeStr,
      channelNames,
      limit,
    });

    const reply = await interaction.reply({
      embeds: [embed],
      components: [row],
      flags: 64,
    });

    let confirmation;
    try {
      confirmation = await reply.awaitMessageComponent({
        componentType: ComponentType.Button,
        filter: (i) => i.user.id === interaction.user.id,
        time: CONFIRMATION_TIMEOUT_MS,
      });
    } catch {
      return interaction.editReply({
        embeds: [cancelledEmbed()],
        components: [],
      });
    }

    if (confirmation.customId === 'cancel') {
      return confirmation.update({
        embeds: [cancelledEmbed()],
        components: [],
      });
    }

    // run the scan
    await confirmation.update({
      embeds: [
        progressEmbed({
          action: 'scan',
          processed: 0,
          matched: 0,
          deleted: 0,
          currentChannel: channelNames[0],
          channelIndex: 0,
          totalChannels: channels.length,
          elapsedMs: 0,
        }),
      ],
      components: [],
    });

    const startTime = Date.now();
    const filters = { userId: targetUser.id, keyword, after, before };
    const perChannel = new Map();
    let totalScanned = 0;
    let totalMatched = 0;

    for (let i = 0; i < channels.length; i++) {
      const channel = channels[i];

      const { messages, scanned } = await scanChannel(channel, filters, {
        limit: limit ? limit - totalMatched : null,
        onProgress: () => {
          interaction.editReply({
            embeds: [
              progressEmbed({
                action: 'scan',
                processed: totalScanned + scanned,
                matched: totalMatched,
                deleted: 0,
                currentChannel: `#${channel.name}`,
                channelIndex: i,
                totalChannels: channels.length,
                elapsedMs: Date.now() - startTime,
              }),
            ],
          }).catch(() => {});
        },
      });

      totalScanned += scanned;
      totalMatched += messages.length;
      perChannel.set(`#${channel.name}`, messages.length);

      if (limit && totalMatched >= limit) break;
    }


    await interaction.editReply({
      embeds: [
        summaryEmbed({
          action: 'scan',
          totalScanned,
          totalMatched,
          totalDeleted: 0,
          perChannel,
          elapsedMs: Date.now() - startTime,
        }),
      ],
    });
  },
};



function parseDate(str, endOfDay = false) {
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const [, year, month, day] = match;
  const date = new Date(`${year}-${month}-${day}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`);

  if (isNaN(date.getTime())) return null;
  return date;
}
