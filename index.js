const path = require('path');
const express = require('express');
const expressLayouts = require('express-ejs-layouts');
const requestLogger = require('./src/middleware/request-logger');
const createCatalogRouter = require('./src/routes/catalog');
const movieIds = require('./src/data/movies');
const tvShowIds = require('./src/data/tvshows');
const budSpencerIds = require('./src/data/bud-spencer');
const bullyHerbigIds = require('./src/data/bully-herbig');
const asterixIds = require('./src/data/asterix');
const { fetchTitleWithProviders, createCachedLoader } = require('./src/services/tmdb');
require('dotenv').config({ path: path.join(__dirname, 'api.env') });

const server = express();

server.use(express.static(path.join(__dirname, 'public')));
server.use(express.urlencoded({ extended: true }));
server.use(requestLogger);

server.use(expressLayouts);
server.set('views', path.join(__dirname, 'views'));
server.set('layout', 'layouts/main');
server.set('view engine', 'ejs');

const homeLoader = createCachedLoader(async apiKey => {
  const requests = [
    ...movieIds.slice(0, 3).map(id => ({ type: 'movie', id })),
    ...tvShowIds.slice(0, 2).map(id => ({ type: 'tv', id }))
  ];
  const results = await Promise.allSettled(
    requests.map(async ({ type, id }) => ({
      type,
      data: await fetchTitleWithProviders(type, id, apiKey)
    }))
  );
  const fulfilled = results.filter(r => r.status === 'fulfilled').map(r => r.value);
  const movies = fulfilled.filter(r => r.type === 'movie').map(r => r.data);
  const tvShows = fulfilled.filter(r => r.type === 'tv').map(r => r.data);
  return {
    data: { movies, tvShows },
    complete: movies.length + tvShows.length === requests.length
  };
}, { retryMs: 60_000 });

async function renderHome(req, res) {
  const apiKey = process.env.TMDB_API_KEY;
  const { movies, tvShows } = apiKey
    ? await homeLoader.get(apiKey)
    : { movies: [], tvShows: [] };
  res.render('pages/index', { movies, tvShows });
}

server.get('/test-api', (req, res) => {
  if (!process.env.TMDB_API_KEY) {
    return res.status(500).send('TMDB_API_KEY fehlt.');
  }
  res.send('API-Key geladen');
});

server.get(['/', '/index'], renderHome);

for (const page of ['watchlist', 'verzeichnis', 'about', 'contact', 'privacy_policy', 'impressum']) {
  server.get(`/${page}`, (req, res) => res.render(`pages/${page}`));
}

server.get('/search', async (req, res) => {
  const query = String(req.query.q ?? '').trim();
  if (!query) return res.redirect('/');

  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) return res.status(500).send('TMDB_API_KEY fehlt.');

  try {
    const url = new URL('https://api.themoviedb.org/3/search/multi');
    url.searchParams.set('api_key', apiKey);
    url.searchParams.set('query', query);
    url.searchParams.set('language', 'de-DE');

    const response = await fetch(url);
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

    res.render('pages/search', { query, results: titles });
  } catch (error) {
    console.error('TMDB-Suche fehlgeschlagen:', error);
    res.status(502).send('Die Suche ist gerade nicht verfügbar.');
  }
});

server.use(['/movies', '/filme'], createCatalogRouter({
  type: 'movie',
  ids: movieIds,
  heading: 'Filme',
  subtitle: 'Unsere Übersicht über Filme und ihre Streaming-Anbieter.',
  errorMessage: 'Beim Laden der Filmdaten ist ein Fehler aufgetreten.',
  details: {
    backLabel: 'Zur Filmübersicht',
    notFoundMessage: 'Film nicht gefunden.',
    loadErrorMessage: 'Der Film konnte gerade nicht geladen werden.'
  }
}));

server.use('/tvshows', createCatalogRouter({
  type: 'tv',
  ids: tvShowIds,
  heading: 'Serien',
  subtitle: 'Unsere Übersicht über Serien und ihre Streaming-Anbieter.',
  errorMessage: 'Beim Laden der Seriendaten ist ein Fehler aufgetreten.',
  details: {
    backLabel: 'Zur Serienübersicht',
    notFoundMessage: 'Serie nicht gefunden.',
    loadErrorMessage: 'Die Serie konnte gerade nicht geladen werden.'
  }
}));

const easterEggGrid = 'row row-cols-2 row-cols-md-3 row-cols-lg-4 g-3 g-md-4';

// Absichtlich nicht in der Navigation verlinkt: versteckte Easter Eggs.
server.use('/budspencer', createCatalogRouter({
  type: 'movie',
  ids: budSpencerIds,
  heading: 'Bud Spencer – Das Easter Egg',
  subtitle: 'Eine kleine Sammlung seiner Filme.',
  errorMessage: 'Die Bud-Spencer-Filme konnten gerade nicht geladen werden.',
  emptyDataFile: 'src/data/bud-spencer.js',
  gridClass: easterEggGrid,
  retryMs: 60_000
}));

server.use('/bullyherbig', createCatalogRouter({
  type: 'movie',
  ids: bullyHerbigIds,
  heading: 'Bully Herbig – Das Easter Egg',
  subtitle: 'Eine kleine Sammlung seiner Filme.',
  errorMessage: 'Die Bully-Herbig-Filme konnten gerade nicht geladen werden.',
  emptyDataFile: 'src/data/bully-herbig.js',
  gridClass: easterEggGrid,
  retryMs: 60_000
}));

server.use('/asterix', createCatalogRouter({
  type: 'movie',
  ids: asterixIds,
  heading: 'Asterix – Das Easter Egg',
  subtitle: 'Eine kleine Sammlung der Asterix-Filme.',
  errorMessage: 'Die Asterix-Filme konnten gerade nicht geladen werden.',
  emptyDataFile: 'src/data/asterix.js',
  gridClass: easterEggGrid,
  retryMs: 60_000
}));

server.get('/help', (req, res) => res.render('pages/help', { submitted: false }));
server.post('/help', (req, res) => res.render('pages/help', { submitted: true }));

const port = process.env.PORT || 3000;
server.listen(port, () => {
  console.log(`Server is running on port ${port}`);
});
