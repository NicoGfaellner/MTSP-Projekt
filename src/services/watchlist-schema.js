const STATUS_VALUES = ['watching', 'completed', 'want', 'dropped', 'paused'];
const MAX_LISTS = 50;
const MAX_ITEMS_PER_LIST = 200;
const MAX_STATUS_ENTRIES = 500;

function createListId() {
  return `list-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeItem(item) {
  if (!item || !['movie', 'tv'].includes(item.type) || item.id == null) return null;
  const id = String(item.id);
  const title = typeof item.title === 'string' ? item.title.trim().slice(0, 200) : '';
  if (!/^[1-9]\d*$/.test(id) || !title) return null;

  const rawYear = String(item.year ?? '');
  const posterPath = typeof item.posterPath === 'string' && /^\/[A-Za-z0-9_-]{1,80}\.(?:jpg|jpeg|png|webp)$/i.test(item.posterPath)
    ? item.posterPath
    : '';

  return {
    id,
    type: item.type,
    title,
    year: /^\d{4}$/.test(rawYear) ? rawYear : '',
    posterPath
  };
}

function normalizeList(list) {
  if (!list || typeof list !== 'object') return null;
  const id = typeof list.id === 'string' && list.id ? list.id.slice(0, 64) : createListId();
  const name = typeof list.name === 'string' && list.name.trim()
    ? list.name.trim().slice(0, 40)
    : 'Meine Watchlist';
  const seen = new Set();
  const items = [];

  for (const rawItem of Array.isArray(list.items) ? list.items : []) {
    const item = normalizeItem(rawItem);
    const key = item ? `${item.type}:${item.id}` : '';
    if (!item || seen.has(key)) continue;
    seen.add(key);
    items.push(item);
    if (items.length >= MAX_ITEMS_PER_LIST) break;
  }

  return { id, name, items };
}

function createDefaultState(items = []) {
  const list = {
    id: createListId(),
    name: 'Meine Watchlist',
    items: items.slice(0, MAX_ITEMS_PER_LIST)
  };
  return { lists: [list], activeListId: list.id, statusEntries: [] };
}

function normalizeState(value) {
  const seenIds = new Set();
  const lists = [];

  for (const rawList of Array.isArray(value?.lists) ? value.lists : []) {
    const list = normalizeList(rawList);
    if (!list) continue;
    while (seenIds.has(list.id)) list.id = createListId();
    seenIds.add(list.id);
    lists.push(list);
    if (lists.length >= MAX_LISTS) break;
  }

  const statusByKey = new Map();
  for (const entry of Array.isArray(value?.statusEntries) ? value.statusEntries : []) {
    if (!entry || !STATUS_VALUES.includes(entry.status)) continue;
    const item = normalizeItem(entry);
    if (!item) continue;
    statusByKey.set(`${item.type}:${item.id}`, { ...item, status: entry.status });
    if (statusByKey.size >= MAX_STATUS_ENTRIES) break;
  }

  const statusEntries = [...statusByKey.values()];
  if (lists.length === 0) return { ...createDefaultState(), statusEntries };

  const activeListId = lists.some(list => list.id === value?.activeListId)
    ? value.activeListId
    : lists[0].id;
  return { lists, activeListId, statusEntries };
}

function hasUserData(state) {
  return Boolean(
    state &&
    (
      state.lists.length > 1 ||
      state.lists[0]?.items.length > 0 ||
      state.lists[0]?.name !== 'Meine Watchlist' ||
      state.statusEntries.length > 0
    )
  );
}

module.exports = {
  STATUS_VALUES,
  createDefaultState,
  normalizeState,
  hasUserData
};
