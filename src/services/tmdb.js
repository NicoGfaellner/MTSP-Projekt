const providerCategories = ['flatrate', 'free', 'ads', 'rent', 'buy'];
const searchUrl = (base, title) => `${base}${encodeURIComponent(title)}`;
const primeVideoSearch = title => searchUrl('https://www.primevideo.com/search?phrase=', title);

const providerUrlGroups = [
  [[8], title => searchUrl('https://www.netflix.com/search?q=', title)],
  [[9, 10, 119, 533, 582, 613, 678, 1806, 1825, 1898, 2100, 2258, 2288, 2293, 2578, 2745], primeVideoSearch],
  [[20], title => searchUrl('https://www.maxdome.de/search?query=', title)],
  [[29, 130], title => searchUrl('https://www.sky.at/suche?query=', title)],
  [[30], title => searchUrl('https://www.wowtv.de/suche?query=', title)],
  [[35], title => searchUrl('https://www.rakuten.tv/at/search?query=', title)],
  [[2, 350], title => searchUrl('https://tv.apple.com/at/search?term=', title)],
  [[304, 421], title => searchUrl('https://www.joyn.at/suche?q=', title)],
  [[337], title => searchUrl('https://www.disneyplus.com/de-at/search?q=', title)],
  [[531], title => searchUrl('https://www.paramountplus.com/search/?q=', title)],
  [[1856], title => searchUrl('https://tv.magenta.at/?q=', title)],
  [[1899], title => searchUrl('https://www.hbomax.com/at/de/search?q=', title)],
  [[2750], title => searchUrl('https://plus.rtl.de/suche?query=', title)],
  [[2784], title => searchUrl('https://www.justwatch.com/at/search?q=', title)]
];

const providerSearchUrls = new Map(
  providerUrlGroups.flatMap(([ids, builder]) => ids.map(id => [id, builder]))
);

function createTtlMap(ttlMs, maxEntries) {
  const store = new Map();
  return {
    get(key) {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (Date.now() >= entry.expiresAt) {
        store.delete(key);
        return undefined;
      }
      return entry.data;
    },
    set(key, data) {
      if (store.has(key)) store.delete(key);
      else if (store.size >= maxEntries) store.delete(store.keys().next().value);
      store.set(key, { data, expiresAt: Date.now() + ttlMs });
    }
  };
}

const titleCache = createTtlMap(10 * 60_000, 500);
const searchCache = createTtlMap(5 * 60_000, 100);
const inFlightTitles = new Map();

function getProviderUrl(providerId, title, providerName) {
  const buildUrl = providerSearchUrls.get(providerId);
  if (buildUrl && title) return buildUrl(title);

  // Amazon-Channel-Anbieter nutzen die Suche des Amazon-Prime-Video-Katalogs.
  if (providerName?.toLowerCase().includes('amazon')) {
    return primeVideoSearch(title || providerName);
  }

  // Nie auf TMDB zurückfallen: unbekannte Anbieter erhalten eine eigene Suche.
  return `https://www.google.com/search?q=${encodeURIComponent(`${providerName || ''} ${title || ''}`.trim())}`;
}

function extractProviders(regionProviders, title) {
  const unique = new Map();
  for (const category of providerCategories) {
    for (const provider of regionProviders[category] || []) {
      if (!provider.logo_path || unique.has(provider.provider_id)) continue;
      unique.set(provider.provider_id, {
        id: provider.provider_id,
        name: provider.provider_name,
        url: getProviderUrl(provider.provider_id, title, provider.provider_name),
        logoUrl: `https://image.tmdb.org/t/p/w92${provider.logo_path}`
      });
    }
  }
  return [...unique.values()];
}

async function fetchTitleWithProviders(type, id, apiKey) {
  const cacheKey = `${type}:${id}`;
  const cached = titleCache.get(cacheKey);
  if (cached) return cached;

  let pending = inFlightTitles.get(cacheKey);
  if (!pending) {
    pending = (async () => {
      const url = new URL(`https://api.themoviedb.org/3/${type}/${id}`);
      url.searchParams.set('api_key', apiKey);
      url.searchParams.set('language', 'de-DE');
      url.searchParams.set('append_to_response', 'watch/providers');

      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) {
        const error = new Error(`TMDB-Daten konnten für ${type} ${id} nicht geladen werden`);
        error.status = response.status;
        throw error;
      }

      const { ['watch/providers']: watchProviders, ...details } = await response.json();
      const result = {
        ...details,
        streamingProviders: extractProviders(
          watchProviders?.results?.AT || {},
          details.title || details.name
        )
      };
      titleCache.set(cacheKey, result);
      return result;
    })().finally(() => {
      inFlightTitles.delete(cacheKey);
    });
    inFlightTitles.set(cacheKey, pending);
  }

  return pending;
}

async function fetchTitleBatch(requests, apiKey, concurrency = 20) {
  const results = new Array(requests.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < requests.length) {
      const index = nextIndex++;
      const { type, id } = requests[index];
      try {
        results[index] = await fetchTitleWithProviders(type, id, apiKey);
      } catch {
        // Ignore individual failures so remaining catalog items still render.
      }
    }
  }

  const workerCount = Math.min(concurrency, requests.length);
  await Promise.all(Array.from({ length: workerCount }, worker));
  const items = results.filter(Boolean);
  return { items, complete: items.length === requests.length };
}

async function searchTitles(query, apiKey) {
  const cacheKey = query.toLocaleLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached) return cached;

  const url = new URL('https://api.themoviedb.org/3/search/multi');
  url.searchParams.set('api_key', apiKey);
  url.searchParams.set('query', query);
  url.searchParams.set('language', 'de-DE');

  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('TMDB-Suche fehlgeschlagen');

  const { results = [] } = await response.json();
  const matches = results
    .filter(item => ['movie', 'tv'].includes(item.media_type))
    .slice(0, 10);

  const titles = await Promise.all(
    matches.map(async item => {
      try {
        const details = await fetchTitleWithProviders(item.media_type, item.id, apiKey);
        return { ...details, mediaType: item.media_type };
      } catch {
        // Keep the search result visible if provider details cannot be loaded.
        return { ...item, mediaType: item.media_type, streamingProviders: [] };
      }
    })
  );

  searchCache.set(cacheKey, titles);
  return titles;
}

function createCachedLoader(loadFn, { ttlMs = 10 * 60_000, retryMs = 30_000 } = {}) {
  const cache = { data: null, expiresAt: 0 };
  let inFlight = null;

  return {
    async get(...args) {
      if (Date.now() < cache.expiresAt && cache.data !== null) return cache.data;
      inFlight ??= loadFn(...args)
        .then(({ data, complete }) => {
          cache.data = data;
          cache.expiresAt = Date.now() + (complete ? ttlMs : retryMs);
          return data;
        })
        .finally(() => {
          inFlight = null;
        });
      return inFlight;
    }
  };
}

module.exports = {
  fetchTitleWithProviders,
  fetchTitleBatch,
  searchTitles,
  getProviderUrl,
  createCachedLoader
};
