const express = require('express');
const { fetchTitleWithProviders, createCachedLoader } = require('../services/tmdb');

function createCatalogRouter({
  type,
  ids,
  heading,
  subtitle,
  errorMessage,
  gridClass = 'row row-cols-3 g-2 g-md-4',
  details = null,
  emptyDataFile = null,
  retryMs = 30_000
}) {
  const router = express.Router();
  const loader = createCachedLoader(async apiKey => {
    const results = await Promise.allSettled(
      ids.map(id => fetchTitleWithProviders(type, id, apiKey))
    );
    const data = results
      .filter(result => result.status === 'fulfilled')
      .map(result => result.value);
    return { data, complete: data.length === ids.length };
  }, { retryMs });

  router.get('/', async (req, res) => {
    const apiKey = process.env.TMDB_API_KEY;
    const locals = {
      type,
      heading,
      subtitle,
      gridClass,
      errorMessage,
      emptyDataFile,
      linkToDetails: Boolean(details),
      basePath: req.baseUrl
    };

    if (ids.length > 0 && !apiKey) {
      console.error('TMDB_API_KEY fehlt.');
      return res.status(500).render('pages/catalog', { ...locals, items: [], loadError: true });
    }

    const items = ids.length > 0 ? await loader.get(apiKey) : [];
    const loadError = ids.length > 0 && items.length === 0;
    res.status(loadError ? 502 : 200).render('pages/catalog', { ...locals, items, loadError });
  });

  if (details) {
    router.get('/:id', async (req, res) => {
      const id = Number(req.params.id);
      const renderDetails = (status, data) => res.status(status).render('pages/media-details', {
        type,
        backHref: req.baseUrl,
        backLabel: details.backLabel,
        item: null,
        message: null,
        ...data
      });

      if (!/^[1-9]\d*$/.test(req.params.id) || !Number.isSafeInteger(id)) {
        return renderDetails(404, { message: details.notFoundMessage });
      }

      const apiKey = process.env.TMDB_API_KEY;
      if (!apiKey) {
        console.error('TMDB_API_KEY fehlt.');
        return renderDetails(500, { message: details.loadErrorMessage });
      }

      try {
        const item = loader.getCached()?.find(entry => entry.id === id)
          ?? await fetchTitleWithProviders(type, id, apiKey);
        return renderDetails(200, { item });
      } catch (error) {
        const status = error.status === 404 ? 404 : 502;
        return renderDetails(status, {
          message: status === 404 ? details.notFoundMessage : details.loadErrorMessage
        });
      }
    });
  }

  return router;
}

module.exports = createCatalogRouter;
