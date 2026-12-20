const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '.env') });
dotenv.config({ path: path.join(__dirname, 'api.env') });

const express = require('express');
const expressLayouts = require('express-ejs-layouts');
const requestLogger = require('./src/middleware/request-logger');
const { securityHeaders, verifySameOrigin } = require('./src/middleware/security');
const { createRateLimiter } = require('./src/middleware/rate-limit');
const createCatalogRouter = require('./src/routes/catalog');
const authRouter = require('./src/routes/auth');
const watchlistApiRouter = require('./src/routes/watchlist-api');
const db = require('./src/services/db');
const { attachUser, hasExplicitSessionSecret } = require('./src/services/auth');
const movieIds = require('./src/data/movies');
const tvShowIds = require('./src/data/tvshows');
const { fetchTitleBatch, searchTitles, createCachedLoader } = require('./src/services/tmdb');

const server = express();
server.disable('x-powered-by');
server.set('trust proxy', 1);
server.use(securityHeaders);

server.use(express.static(path.join(__dirname, 'public'), {
  maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0
}));
server.use(express.urlencoded({ extended: false, limit: '16kb', parameterLimit: 20 }));
server.use(express.json({ limit: '256kb' }));
server.use(verifySameOrigin);
server.use(requestLogger);
server.use(attachUser);

server.use(expressLayouts);
server.set('views', path.join(__dirname, 'views'));
server.set('layout', 'layouts/main');
server.set('view engine', 'ejs');

const homeLoader = createCachedLoader(async apiKey => {
  const requests = [
    ...movieIds.slice(0, 3).map(id => ({ type: 'movie', id })),
    ...tvShowIds.slice(0, 2).map(id => ({ type: 'tv', id }))
  ];
  const { items, complete } = await fetchTitleBatch(requests, apiKey);
  return {
    data: {
      movies: items.filter(item => typeof item.title === 'string'),
      tvShows: items.filter(item => typeof item.title !== 'string')
    },
    complete
  };
}, { retryMs: 60_000 });

async function renderHome(req, res) {
  const apiKey = process.env.TMDB_API_KEY;
  const data = apiKey ? await homeLoader.get(apiKey) : { movies: [], tvShows: [] };
  res.render('pages/index', data);
}

server.use(authRouter);
server.use(watchlistApiRouter);

server.get('/test-api', (req, res) => {
  if (!process.env.TMDB_API_KEY) return res.status(500).send('Service nicht bereit.');
  res.send('OK');
});

server.get(['/', '/index'], renderHome);

for (const page of ['watchlist', 'verzeichnis', 'about', 'contact', 'privacy_policy', 'impressum']) {
  server.get(`/${page}`, (req, res) => res.render(`pages/${page}`));
}

const searchLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  onLimit: (req, res) => res.status(429).send('Zu viele Suchanfragen. Bitte kurz warten.')
});

server.get('/search', searchLimiter, async (req, res) => {
  const query = String(req.query.q ?? '').trim().slice(0, 120);
  if (!query) return res.redirect('/');

  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) return res.status(500).send('TMDB_API_KEY fehlt.');

  try {
    const results = await searchTitles(query, apiKey);
    res.render('pages/search', { query, results });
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

// Absichtlich nicht in der Navigation verlinkt: versteckte Easter Eggs.
const easterEggs = [
  { path: '/budspencer', dataFile: 'src/data/bud-spencer.js', heading: 'Bud Spencer – Das Easter Egg', subtitle: 'Eine kleine Sammlung seiner Filme.', errorMessage: 'Die Bud-Spencer-Filme konnten gerade nicht geladen werden.' },
  { path: '/bullyherbig', dataFile: 'src/data/bully-herbig.js', heading: 'Bully Herbig – Das Easter Egg', subtitle: 'Eine kleine Sammlung seiner Filme.', errorMessage: 'Die Bully-Herbig-Filme konnten gerade nicht geladen werden.' },
  { path: '/asterix', dataFile: 'src/data/asterix.js', heading: 'Asterix – Das Easter Egg', subtitle: 'Eine kleine Sammlung der Asterix-Filme.', errorMessage: 'Die Asterix-Filme konnten gerade nicht geladen werden.' }
];

for (const egg of easterEggs) {
  server.use(egg.path, createCatalogRouter({
    type: 'movie',
    ids: require(`./${egg.dataFile}`),
    heading: egg.heading,
    subtitle: egg.subtitle,
    errorMessage: egg.errorMessage,
    emptyDataFile: egg.dataFile,
    gridClass: 'row row-cols-2 row-cols-md-3 row-cols-lg-4 g-3 g-md-4',
    retryMs: 60_000
  }));
}

const helpLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 10 });

server.get('/help', (req, res) => res.render('pages/help', { submitted: false }));
server.post('/help', helpLimiter, (req, res) => res.render('pages/help', { submitted: true }));

if (process.env.NODE_ENV === 'production' && !hasExplicitSessionSecret) {
  console.warn('WARNUNG: SESSION_SECRET ist nicht explizit gesetzt.');
}

server.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Nicht gefunden.' });
  }
  return res.status(404).send('Seite nicht gefunden.');
});

server.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Ungültiges JSON.' });
  }
  if (err?.type === 'entity.too.large') {
    if (req.path.startsWith('/api/')) {
      return res.status(413).json({ error: 'Anfrage ist zu groß.' });
    }
    return res.status(413).send('Anfrage ist zu groß.');
  }
  console.error('Unbehandelter Serverfehler:', err);
  if (req.path.startsWith('/api/')) {
    return res.status(500).json({ error: 'Interner Serverfehler.' });
  }
  return res.status(500).send('Interner Serverfehler.');
});

const port = process.env.PORT || 3000;
server.listen(port, () => {
  console.log(`Server is running on port ${port} (DB: ${db.mode})`);
});
