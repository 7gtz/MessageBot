const { ChannelType } = require('discord.js');
const { applyFilters } = require('./filters');
const {
  FETCH_BATCH_SIZE,
  DELETE_DELAY_MS,
  BULK_DELETE_CUTOFF_MS,
  PROGRESS_UPDATE_INTERVAL,
} = require('../config');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// returns specified channels, or all readable text channels in the guild
function resolveChannels(guild, specified) {
  if (specified.length > 0) return specified;

  return guild.channels.cache.filter(
    (ch) =>
      (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement) &&
      ch.permissionsFor(guild.members.me)?.has(['ViewChannel', 'ReadMessageHistory'])
  ).map((ch) => ch);
}

// scans a channel for messages matching filters, returns { messages, scanned }
// messages is an array of { id, createdTimestamp } for matched messages
async function scanChannel(channel, filters, options = {}) {
  const { limit = null, onProgress = null } = options;
  const matched = [];
  let scanned = 0;
  let cursor = null;

  // snowflake trick: jump to `before` date instead of scanning from latest
  const DISCORD_EPOCH = 1420070400000n;

  while (true) {
    if (limit && matched.length >= limit) break;

    const fetchOpts = { limit: FETCH_BATCH_SIZE };
    if (cursor) {
      fetchOpts.before = cursor;
    } else if (filters.before) {
      fetchOpts.before = ((BigInt(filters.before.getTime()) - DISCORD_EPOCH) << 22n).toString();
    }

    let batch;
    try {
      batch = await channel.messages.fetch(fetchOpts);
    } catch (err) {
      // no permission or channel gone
      if (err.code === 50001 || err.code === 10003) break;
      throw err;
    }

    if (batch.size === 0) break;

    let hitDateFloor = false;

    for (const msg of batch.values()) {
      scanned++;

      // past the `after` boundary, done with this channel
      if (filters.after && msg.createdAt < filters.after) {
        hitDateFloor = true;
        break;
      }

      if (applyFilters(msg, filters)) {
        matched.push({ id: msg.id, createdTimestamp: msg.createdTimestamp });
        if (limit && matched.length >= limit) break;
      }
    }

    if (onProgress) onProgress({ scanned, matched: matched.length });
    if (hitDateFloor) break;

    cursor = batch.last().id;
    await sleep(200);
  }

  return { messages: matched, scanned };
}

// deletes messages, using bulkDelete for recent ones and individual delete for old ones.
// returns total number of messages actually deleted.
async function deleteMessages(channel, messages, onProgress = null) {
  if (messages.length === 0) return 0;

  const cutoff = Date.now() - BULK_DELETE_CUTOFF_MS;
  const recent = messages.filter((m) => m.createdTimestamp > cutoff);
  const old = messages.filter((m) => m.createdTimestamp <= cutoff);
  let deleted = 0;

  // bulk delete recent messages in chunks of 100
  if (recent.length > 0) {
    for (let i = 0; i < recent.length; i += 100) {
      const ids = recent.slice(i, i + 100).map((m) => m.id);
      try {
        if (ids.length === 1) {
          const msg = await channel.messages.fetch(ids[0]).catch(() => null);
          if (msg) { await msg.delete(); deleted++; }
        } else {
          const result = await channel.bulkDelete(ids, true);
          deleted += result.size;
        }
      } catch (err) {
        console.error(`bulk delete error in #${channel.name}:`, err.message);
      }

      if (onProgress) onProgress({ deleted });
      await sleep(500);
    }
  }

  // old messages have to go one by one
  for (const m of old) {
    try {
      const msg = await channel.messages.fetch(m.id).catch(() => null);
      if (msg) { await msg.delete(); deleted++; }
    } catch (err) {
      console.error(`delete error in #${channel.name}:`, err.message);
    }

    if (onProgress && deleted % PROGRESS_UPDATE_INTERVAL === 0) {
      onProgress({ deleted });
    }

    await sleep(DELETE_DELAY_MS);
  }

  if (onProgress) onProgress({ deleted });
  return deleted;
}

module.exports = { resolveChannels, scanChannel, deleteMessages, sleep };
