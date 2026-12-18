(() => {
  const storageKey = 'watchdeck.watchlists.v2';
  const legacyStorageKey = 'watchdeck.watchlist.v1';
  const $ = selector => document.querySelector(selector);
  const watchlistContainer = $('[data-watchlist-results]');
  const directoryContainer = $('[data-status-directory]');
  const listSelect = $('[data-watchlist-select]');
  const statusFilter = $('[data-status-filter]');
  const createForm = $('[data-watchlist-create]');
  const renameForm = $('[data-watchlist-rename]');
  const renameInput = renameForm?.elements.namedItem('name');
  const deleteButton = $('[data-watchlist-delete]');
  const pickerDialog = $('[data-watchlist-dialog]');
  const pickerItemLabel = $('[data-watchlist-dialog-item]');
  const pickerSelect = $('[data-watchlist-target]');
  const pickerStatus = $('[data-watchlist-dialog-status]');
  const pickerAddButton = $('[data-watchlist-dialog-add]');
  const pickerRemoveButton = $('[data-watchlist-dialog-remove]');
  const pickerCloseButton = $('[data-watchlist-dialog-close]');
  let announcement = $('[data-watchlist-announcement]');
  let pendingItem = null;

  const statusOptions = [
    { value: 'watching', label: 'Schaue gerade' },
    { value: 'completed', label: 'Fertig geschaut' },
    { value: 'want', label: 'Will schauen' },
    { value: 'dropped', label: 'Abgebrochen' },
    { value: 'paused', label: 'Pausiert' }
  ];

  if (!announcement) {
    announcement = el('p', { className: 'visually-hidden', attrs: { 'aria-live': 'polite' } });
    document.body.appendChild(announcement);
  }

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, val] of Object.entries(props)) {
      if (val == null) continue;
      if (key === 'dataset') Object.assign(node.dataset, val);
      else if (key === 'attrs') {
        for (const [attr, attrVal] of Object.entries(val)) node.setAttribute(attr, attrVal);
      } else {
        node[key] = val;
      }
    }
    node.append(...children.filter(child => child != null));
    return node;
  }

  const createListId = () => `list-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  const itemKey = item => `${item.type}:${item.id}`;
  const detailUrl = item => `/${item.type === 'tv' ? 'tvshows' : 'movies'}/${encodeURIComponent(item.id)}`;
  const activeList = () => state.lists.find(list => list.id === state.activeListId) || state.lists[0];
  const hasDuplicateName = (name, excludedId) => {
    const normalized = name.toLocaleLowerCase();
    return state.lists.some(list => list.id !== excludedId && list.name.toLocaleLowerCase() === normalized);
  };

  function normalizeItem(item) {
    if (!item || !['movie', 'tv'].includes(item.type) || item.id == null) return null;
    const id = String(item.id);
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!/^[1-9]\d*$/.test(id) || !title) return null;

    const rawYear = String(item.year ?? '');
    const posterPath = typeof item.posterPath === 'string' && /^\/[A-Za-z0-9._/-]+$/.test(item.posterPath)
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

  const itemFromDataset = ds => normalizeItem({
    id: ds.id,
    type: ds.type,
    title: ds.title,
    year: ds.year,
    posterPath: ds.posterPath
  });

  function normalizeStatusEntry(entry) {
    if (!entry || !statusOptions.some(option => option.value === entry.status)) return null;
    const item = normalizeItem(entry);
    return item ? { ...item, status: entry.status } : null;
  }

  function normalizeList(list) {
    if (!list || typeof list !== 'object') return null;
    const id = typeof list.id === 'string' && list.id ? list.id : createListId();
    const name = typeof list.name === 'string' && list.name.trim()
      ? list.name.trim().slice(0, 40)
      : 'Meine Watchlist';
    const seen = new Set();
    const items = (Array.isArray(list.items) ? list.items : [])
      .map(normalizeItem)
      .filter(item => item && !seen.has(itemKey(item)) && seen.add(itemKey(item)));
    return { id, name, items };
  }

  function createDefaultState(items = []) {
    const list = { id: createListId(), name: 'Meine Watchlist', items };
    return { lists: [list], activeListId: list.id, statusEntries: [] };
  }

  function normalizeState(value) {
    const lists = Array.isArray(value?.lists) ? value.lists.map(normalizeList).filter(Boolean) : [];
    const seenIds = new Set();
    for (const list of lists) {
      while (seenIds.has(list.id)) list.id = createListId();
      seenIds.add(list.id);
    }

    const statusByKey = new Map();
    (Array.isArray(value?.statusEntries) ? value.statusEntries : [])
      .map(normalizeStatusEntry)
      .filter(Boolean)
      .forEach(item => statusByKey.set(itemKey(item), item));

    if (lists.length === 0) {
      return { ...createDefaultState(), statusEntries: [...statusByKey.values()] };
    }

    const activeListId = lists.some(list => list.id === value?.activeListId) ? value.activeListId : lists[0].id;
    return { lists, activeListId, statusEntries: [...statusByKey.values()] };
  }

  function loadState() {
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) return normalizeState(JSON.parse(stored));
    } catch {
      // Start with a local default if browser storage is unavailable or invalid.
    }

    let oldItems = [];
    try {
      const legacy = JSON.parse(localStorage.getItem(legacyStorageKey) || '[]');
      if (Array.isArray(legacy)) oldItems = legacy.map(normalizeItem).filter(Boolean);
    } catch {
      // Ignore invalid legacy data and create a fresh list.
    }

    const initial = normalizeState(createDefaultState(oldItems));
    try {
      localStorage.setItem(storageKey, JSON.stringify(initial));
      localStorage.removeItem(legacyStorageKey);
    } catch {
      // The list still works for this page if persistent storage is blocked.
    }
    return initial;
  }

  let state = loadState();

  function copyState() {
    return {
      activeListId: state.activeListId,
      lists: state.lists.map(list => ({ ...list, items: [...list.items] })),
      statusEntries: state.statusEntries.map(item => ({ ...item }))
    };
  }

  function saveState(nextState) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(nextState));
      state = nextState;
      return true;
    } catch {
      announcement.textContent = 'Die Watchlists konnten in diesem Browser nicht gespeichert werden.';
      return false;
    }
  }

  function updateState(mutator, message) {
    const nextState = copyState();
    if (mutator(nextState) === false) return false;
    if (!saveState(nextState)) return false;
    if (message) announcement.textContent = typeof message === 'function' ? message(nextState) : message;
    render();
    return true;
  }

  function fillListOptions(select, preferredId) {
    if (!select) return;
    select.replaceChildren(
      ...state.lists.map(list => el('option', { value: list.id, textContent: list.name }))
    );
    select.value = state.lists.some(list => list.id === preferredId) ? preferredId : activeList().id;
  }

  function createEmptyState(message, withLinks = false) {
    const children = [el('p', { className: withLinks ? '' : 'mb-0', textContent: message })];
    if (withLinks) {
      children.push(el('p', { className: 'mb-0' },
        el('a', { href: '/movies', textContent: 'Filme ansehen' }),
        ' · ',
        el('a', { href: '/tvshows', textContent: 'Serien ansehen' })
      ));
    }
    return el('div', { className: 'content-panel' }, ...children);
  }

  function createStatusSelect(item) {
    const select = el('select', {
      className: 'form-select form-select-sm movie-status-select',
      dataset: {
        statusSelect: '',
        id: item.id,
        type: item.type,
        title: item.title,
        year: item.year || '',
        posterPath: item.posterPath || ''
      },
      attrs: { 'aria-label': `Status für ${item.title}` }
    },
      el('option', { value: '', textContent: 'Status auswählen' }),
      ...statusOptions.map(s => el('option', { value: s.value, textContent: s.label }))
    );
    const saved = state.statusEntries.find(entry => itemKey(entry) === itemKey(item));
    select.value = saved?.status || item.status || '';
    return select;
  }

  function createItemCard(item, { removable = false } = {}) {
    const url = detailUrl(item);
    const posterLink = item.posterPath
      ? el('a', { href: url, attrs: { 'aria-label': `Details zu ${item.title} öffnen` } },
          el('img', {
            className: 'd-block w-100 rounded movie-card-poster',
            src: `https://image.tmdb.org/t/p/w500${item.posterPath}`,
            alt: `Poster zu ${item.title}`,
            loading: 'lazy'
          })
        )
      : null;

    const removeButton = removable
      ? el('button', {
          type: 'button',
          className: 'btn btn-sm watchlist-button watchlist-remove-button',
          textContent: 'Aus dieser Watchlist entfernen',
          dataset: { watchlistRemove: '', id: item.id, type: item.type },
          attrs: { 'aria-label': `${item.title} aus der Watchlist entfernen` }
        })
      : null;

    return el('div', { className: 'col' },
      el('article', { className: 'movie-card' },
        posterLink,
        el('div', { className: 'movie-info text-break' },
          el('h2', { className: 'h6 mb-1' },
            el('a', { className: 'watchlist-title-link', href: url, textContent: item.title })
          ),
          el('span', {
            className: 'watchlist-metadata',
            textContent: `${item.year || 'Jahr offen'} · ${item.type === 'tv' ? 'Serie' : 'Film'}`
          }),
          removeButton,
          createStatusSelect(item)
        )
      )
    );
  }

  function updateAddButtons() {
    document.querySelectorAll('[data-watchlist-add]').forEach(button => {
      const key = `${button.dataset.type}:${button.dataset.id}`;
      const savedIn = state.lists.filter(list => list.items.some(item => itemKey(item) === key));
      button.textContent = 'Zur Watchlist hinzufügen';
      button.title = savedIn.length > 0
        ? `Bereits gespeichert in: ${savedIn.map(list => list.name).join(', ')}. Klicken zum Auswählen.`
        : 'Klicken, um eine Watchlist auszuwählen.';
    });
  }

  function updateStatusControls() {
    const statuses = new Map(state.statusEntries.map(item => [itemKey(item), item.status]));
    document.querySelectorAll('[data-status-select]').forEach(select => {
      select.value = statuses.get(`${select.dataset.type}:${select.dataset.id}`) || '';
    });
  }

  function updatePickerState() {
    if (!pendingItem || !pickerSelect) return;
    const list = state.lists.find(item => item.id === pickerSelect.value) || activeList();
    const alreadySaved = list.items.some(item => itemKey(item) === itemKey(pendingItem));
    pickerStatus.textContent = alreadySaved
      ? `„${pendingItem.title}“ ist bereits in „${list.name}“ gespeichert.`
      : `„${pendingItem.title}“ wird zu „${list.name}“ hinzugefügt.`;
    pickerAddButton.hidden = alreadySaved;
    pickerRemoveButton.hidden = !alreadySaved;
    pickerRemoveButton.textContent = `Aus „${list.name}“ entfernen`;
  }

  function renderWatchlist() {
    if (!watchlistContainer) return;
    const list = activeList();
    if (list.items.length === 0) {
      watchlistContainer.replaceChildren(
        createEmptyState(`„${list.name}“ ist noch leer. Füge Filme oder Serien über „Zur Watchlist hinzufügen“ hinzu.`, true)
      );
      return;
    }
    watchlistContainer.replaceChildren(
      el('div', { className: 'row row-cols-2 row-cols-md-3 row-cols-lg-5 g-2 g-md-4' },
        ...list.items.map(item => createItemCard(item, { removable: true }))
      )
    );
  }

  function renderStatusDirectory() {
    if (!directoryContainer) return;
    const selectedStatus = statusFilter?.value || '';
    const matching = state.statusEntries.filter(item => !selectedStatus || item.status === selectedStatus);

    if (matching.length === 0) {
      const label = statusOptions.find(s => s.value === selectedStatus)?.label;
      const msg = selectedStatus
        ? `Im Status „${label}“ gibt es noch keine Titel.`
        : 'Dein Verzeichnis ist noch leer. Wähle bei einem Film oder einer Serie einen Status aus.';
      directoryContainer.replaceChildren(createEmptyState(msg, !selectedStatus));
      return;
    }

    const sections = statusOptions
      .map(status => ({
        ...status,
        items: matching
          .filter(item => item.status === status.value)
          .sort((a, b) => a.title.localeCompare(b.title, 'de'))
      }))
      .filter(group => group.items.length > 0)
      .map(group => el('section', { className: 'status-directory-group' },
        el('h2', { className: 'section-title h4', textContent: `${group.label} (${group.items.length})` }),
        el('div', { className: 'row row-cols-2 row-cols-md-3 row-cols-lg-5 g-2 g-md-4' },
          ...group.items.map(item => createItemCard(item))
        )
      ));

    directoryContainer.replaceChildren(...sections);
  }

  function render() {
    fillListOptions(listSelect, activeList().id);
    if (renameInput && document.activeElement !== renameInput) {
      renameInput.value = activeList().name;
    }
    updateAddButtons();
    updateStatusControls();
    renderWatchlist();
    renderStatusDirectory();
    if (pickerDialog?.open && pendingItem) {
      fillListOptions(pickerSelect, pickerSelect.value);
      updatePickerState();
    }
  }

  createForm?.addEventListener('submit', event => {
    event.preventDefault();
    const name = String(createForm.elements.namedItem('name').value || '').trim().slice(0, 40);
    if (!name) return;
    if (hasDuplicateName(name)) {
      announcement.textContent = 'Es gibt bereits eine Watchlist mit diesem Namen.';
      return;
    }
    if (updateState(next => {
      const list = { id: createListId(), name, items: [] };
      next.lists.push(list);
      next.activeListId = list.id;
    }, `Watchlist „${name}“ erstellt.`)) {
      createForm.reset();
    }
  });

  listSelect?.addEventListener('change', () => {
    if (!state.lists.some(list => list.id === listSelect.value)) return;
    updateState(next => { next.activeListId = listSelect.value; });
  });

  renameForm?.addEventListener('submit', event => {
    event.preventDefault();
    const name = String(renameInput.value || '').trim().slice(0, 40);
    if (!name) return;
    const list = activeList();
    if (hasDuplicateName(name, list.id)) {
      announcement.textContent = 'Es gibt bereits eine Watchlist mit diesem Namen.';
      return;
    }
    updateState(next => {
      next.lists.find(item => item.id === list.id).name = name;
    }, `Watchlist in „${name}“ umbenannt.`);
  });

  deleteButton?.addEventListener('click', () => {
    const list = activeList();
    const isLast = state.lists.length === 1;
    const warning = isLast
      ? `„${list.name}“ und alle ${list.items.length} Einträge löschen? Danach wird eine neue leere „Meine Watchlist“ angelegt.`
      : `„${list.name}“ und alle ${list.items.length} Einträge löschen?`;
    if (!window.confirm(warning)) return;

    updateState(next => {
      next.lists = next.lists.filter(item => item.id !== list.id);
      if (next.lists.length === 0) {
        const fresh = { id: createListId(), name: 'Meine Watchlist', items: [] };
        next.lists.push(fresh);
      }
      next.activeListId = next.lists[0].id;
    }, isLast
      ? 'Watchlist gelöscht. Eine neue leere Meine Watchlist wurde angelegt.'
      : `Watchlist „${list.name}“ gelöscht.`);
  });

  statusFilter?.addEventListener('change', renderStatusDirectory);

  document.addEventListener('change', event => {
    const select = event.target instanceof HTMLSelectElement && event.target.matches('[data-status-select]')
      ? event.target
      : null;
    if (!select) return;

    const item = itemFromDataset(select.dataset);
    if (!item) return;

    let message = '';
    const updated = updateState(next => {
      const idx = next.statusEntries.findIndex(entry => itemKey(entry) === itemKey(item));
      if (!select.value) {
        if (idx < 0) return false;
        next.statusEntries.splice(idx, 1);
        message = `Status von „${item.title}“ entfernt.`;
      } else {
        const option = statusOptions.find(status => status.value === select.value);
        if (!option) return false;
        const entry = { ...item, status: select.value };
        if (idx >= 0) next.statusEntries[idx] = entry;
        else next.statusEntries.push(entry);
        message = `„${item.title}“: ${option.label}.`;
      }
    });

    if (updated && message) announcement.textContent = message;
    else if (!updated) updateStatusControls();
  });

  pickerSelect?.addEventListener('change', updatePickerState);

  pickerAddButton?.addEventListener('click', () => {
    if (!pendingItem || !pickerSelect) return;
    let listName = '';
    const saved = updateState(next => {
      const list = next.lists.find(item => item.id === pickerSelect.value);
      if (!list || list.items.some(item => itemKey(item) === itemKey(pendingItem))) return false;
      list.items.push(pendingItem);
      next.activeListId = list.id;
      listName = list.name;
    });
    if (saved) {
      announcement.textContent = `Zu „${listName}“ hinzugefügt.`;
      pickerDialog.close();
    }
  });

  pickerRemoveButton?.addEventListener('click', () => {
    if (!pendingItem || !pickerSelect) return;
    let listName = '';
    const saved = updateState(next => {
      const list = next.lists.find(item => item.id === pickerSelect.value);
      if (!list) return false;
      const idx = list.items.findIndex(item => itemKey(item) === itemKey(pendingItem));
      if (idx < 0) return false;
      list.items.splice(idx, 1);
      next.activeListId = list.id;
      listName = list.name;
    });
    if (saved) {
      announcement.textContent = `Aus „${listName}“ entfernt.`;
      pickerDialog.close();
    }
  });

  pickerCloseButton?.addEventListener('click', () => pickerDialog.close());
  pickerDialog?.addEventListener('close', () => { pendingItem = null; });

  document.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target : null;
    const addButton = target?.closest('[data-watchlist-add]');
    if (addButton) {
      const item = itemFromDataset(addButton.dataset);
      if (item && pickerDialog && pickerSelect) {
        pendingItem = item;
        pickerItemLabel.textContent = item.title;
        fillListOptions(pickerSelect, activeList().id);
        updatePickerState();
        pickerDialog.showModal();
      }
      return;
    }

    const removeButton = target?.closest('[data-watchlist-remove]');
    if (!removeButton) return;
    const type = removeButton.dataset.type;
    const id = String(removeButton.dataset.id || '');
    if (!['movie', 'tv'].includes(type) || !/^[1-9]\d*$/.test(id)) return;

    let listName = '';
    const removed = updateState(next => {
      const list = next.lists.find(item => item.id === next.activeListId);
      const idx = list?.items.findIndex(item => itemKey(item) === `${type}:${id}`) ?? -1;
      if (idx < 0) return false;
      list.items.splice(idx, 1);
      listName = list.name;
    });
    if (removed) announcement.textContent = `Eintrag aus „${listName}“ entfernt.`;
  });

  window.addEventListener('storage', event => {
    if (event.key !== storageKey && event.key !== null) return;
    try {
      state = event.newValue ? normalizeState(JSON.parse(event.newValue)) : createDefaultState();
    } catch {
      state = createDefaultState();
    }
    render();
  });

  render();
})();
