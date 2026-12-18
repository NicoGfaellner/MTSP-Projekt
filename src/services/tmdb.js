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

async function fetchTitleWithProviders(type, id, apiKey) {
  const detailsUrl = new URL(`https://api.themoviedb.org/3/${type}/${id}`);
  const providersUrl = new URL(`https://api.themoviedb.org/3/${type}/${id}/watch/providers`);

  detailsUrl.searchParams.set('api_key', apiKey);
  detailsUrl.searchParams.set('language', 'de-DE');
  providersUrl.searchParams.set('api_key', apiKey);

  const [detailsResponse, providersResponse] = await Promise.all([
    fetch(detailsUrl, { signal: AbortSignal.timeout(5000) }),
    fetch(providersUrl, { signal: AbortSignal.timeout(5000) })
  ]);

  if (!detailsResponse.ok || !providersResponse.ok) {
    const error = new Error(`TMDB-Daten konnten für ${type} ${id} nicht geladen werden`);
    error.status = !detailsResponse.ok ? detailsResponse.status : providersResponse.status;
    throw error;
  }

  const [details, providers] = await Promise.all([
    detailsResponse.json(),
    providersResponse.json()
  ]);

  const regionProviders = providers.results?.AT || {};
  const uniqueProviders = new Map();

  for (const category of providerCategories) {
    for (const provider of regionProviders[category] || []) {
      if (!provider.logo_path || uniqueProviders.has(provider.provider_id)) continue;
      uniqueProviders.set(provider.provider_id, {
        id: provider.provider_id,
        name: provider.provider_name,
        url: getProviderUrl(
          provider.provider_id,
          details.title || details.name,
          provider.provider_name
        ),
        logoUrl: `https://image.tmdb.org/t/p/w92${provider.logo_path}`
      });
    }
  }

  return {
    ...details,
    streamingProviders: [...uniqueProviders.values()]
  };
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
    },
    getCached() {
      return Date.now() < cache.expiresAt ? cache.data : null;
    }
  };
}

module.exports = { fetchTitleWithProviders, getProviderUrl, createCachedLoader };
