function matchesUser(msg, userId) {
  return msg.author.id === userId;
}

function matchesKeyword(msg, keyword) {
  if (!keyword) return true;
  return msg.content.toLowerCase().includes(keyword.toLowerCase());
}

function matchesDateRange(msg, after, before) {
  const ts = msg.createdAt;
  if (after && ts < after) return false;
  if (before && ts > before) return false;
  return true;
}

function applyFilters(msg, filters) {
  return (
    matchesUser(msg, filters.userId) &&
    matchesKeyword(msg, filters.keyword) &&
    matchesDateRange(msg, filters.after, filters.before)
  );
}

module.exports = { matchesUser, matchesKeyword, matchesDateRange, applyFilters };
