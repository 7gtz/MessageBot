const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const { COLORS } = require('../config');

function confirmationEmbed({ action, targetUser, keyword, after, before, channelNames, limit }) {
  const isPurge = action === 'purge';

  const fields = [
    { name: 'Target User', value: `<@${targetUser.id}> (${targetUser.tag})`, inline: true },
    { name: 'Channels', value: channelNames.length <= 10
        ? channelNames.join(', ')
        : `${channelNames.slice(0, 10).join(', ')} ... and ${channelNames.length - 10} more`,
      inline: true,
    },
  ];

  if (keyword) fields.push({ name: 'Keyword', value: `\`${keyword}\``, inline: true });
  if (after) fields.push({ name: 'After', value: after, inline: true });
  if (before) fields.push({ name: 'Before', value: before, inline: true });
  if (limit) fields.push({ name: 'Limit', value: `${limit.toLocaleString()} messages`, inline: true });

  const embed = new EmbedBuilder()
    .setTitle(isPurge ? 'Confirm Message Purge' : 'Confirm Message Scan')
    .setDescription(
      isPurge
        ? '**This action is irreversible.** All matching messages will be permanently deleted.'
        : 'This will scan for matching messages without deleting anything.'
    )
    .setColor(isPurge ? COLORS.DANGER : COLORS.INFO)
    .addFields(fields)
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('confirm')
      .setLabel(isPurge ? 'Confirm Purge' : 'Start Scan')
      .setStyle(isPurge ? ButtonStyle.Danger : ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('cancel')
      .setLabel('Cancel')
      .setStyle(ButtonStyle.Secondary),
  );

  return { embed, row };
}

function progressEmbed({ action, processed, matched, deleted, currentChannel, channelIndex, totalChannels, elapsedMs }) {
  const isPurge = action === 'purge';
  const elapsed = formatDuration(elapsedMs);
  const bar = buildProgressBar(channelIndex + 1, totalChannels);

  const embed = new EmbedBuilder()
    .setTitle(isPurge ? 'Purging Messages...' : 'Scanning Messages...')
    .setColor(COLORS.WARNING)
    .setDescription(`${bar}\n\nChannel **${channelIndex + 1}/${totalChannels}**: ${currentChannel}`)
    .addFields(
      { name: 'Scanned', value: processed.toLocaleString(), inline: true },
      { name: 'Matches', value: matched.toLocaleString(), inline: true },
      ...(isPurge ? [{ name: 'Deleted', value: deleted.toLocaleString(), inline: true }] : []),
      { name: 'Elapsed', value: elapsed, inline: true },
    )
    .setTimestamp();

  return embed;
}

function summaryEmbed({ action, totalScanned, totalMatched, totalDeleted, perChannel, elapsedMs }) {
  const isPurge = action === 'purge';
  const elapsed = formatDuration(elapsedMs);

  let breakdown = '';
  for (const [name, count] of perChannel.entries()) {
    if (count > 0) breakdown += `• **${name}**: ${count.toLocaleString()}\n`;
  }
  if (!breakdown) breakdown = 'No matching messages found.';

  const embed = new EmbedBuilder()
    .setTitle(isPurge ? 'Purge Complete' : 'Scan Complete')
    .setColor(COLORS.SUCCESS)
    .addFields(
      { name: 'Scanned', value: totalScanned.toLocaleString(), inline: true },
      { name: 'Matches', value: totalMatched.toLocaleString(), inline: true },
      ...(isPurge ? [{ name: 'Deleted', value: totalDeleted.toLocaleString(), inline: true }] : []),
      { name: 'Duration', value: elapsed, inline: true },
      { name: 'Breakdown', value: breakdown },
    )
    .setTimestamp();

  return embed;
}

function cancelledEmbed() {
  return new EmbedBuilder()
    .setTitle('Cancelled')
    .setDescription('No messages were deleted.')
    .setColor(COLORS.DANGER)
    .setTimestamp();
}

function errorEmbed(message) {
  return new EmbedBuilder()
    .setTitle('Error')
    .setDescription(message)
    .setColor(COLORS.DANGER)
    .setTimestamp();
}

// helpers

function formatDuration(ms) {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rs = s % 60;
  if (m < 60) return `${m}m ${rs}s`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return `${h}h ${rm}m ${rs}s`;
}

function buildProgressBar(current, total) {
  const filled = Math.round((current / total) * 20);
  const empty = 20 - filled;
  const pct = Math.round((current / total) * 100);
  return `\`[${'█'.repeat(filled)}${'░'.repeat(empty)}]\` ${pct}%`;
}

module.exports = { confirmationEmbed, progressEmbed, summaryEmbed, cancelledEmbed, errorEmbed };
