const express = require('express');
const db = require('../services/db');
const { clearSessionCookie } = require('../services/auth');
const { normalizeState } = require('../services/watchlist-schema');
const { noStore, requireJson } = require('../middleware/security');
const { createRateLimiter } = require('../middleware/rate-limit');

const router = express.Router();

const apiLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 60,
  onLimit: (req, res) => res.status(429).json({ error: 'Zu viele Anfragen. Bitte kurz warten.' })
});

router.use('/api/watchlist', noStore, apiLimiter);

router.get('/api/watchlist', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Nicht angemeldet.' });

  try {
    const user = await db.getUserByUsername(req.user.id);
    if (!user) {
      clearSessionCookie(res, req);
      return res.status(401).json({ error: 'Nicht angemeldet.' });
    }
    return res.json({
      state: normalizeState(user.watchlistState),
      storage: db.mode
    });
  } catch (error) {
    console.error('Watchlist laden fehlgeschlagen:', error);
    return res.status(500).json({ error: 'Watchlist konnte nicht geladen werden.' });
  }
});

router.put('/api/watchlist', requireJson, async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Nicht angemeldet.' });

  try {
    const state = normalizeState(req.body);
    const updated = await db.updateWatchlistState(req.user.id, state);
    if (!updated) {
      clearSessionCookie(res, req);
      return res.status(401).json({ error: 'Nicht angemeldet.' });
    }
    return res.json({ state });
  } catch (error) {
    console.error('Watchlist speichern fehlgeschlagen:', error);
    return res.status(500).json({ error: 'Watchlist konnte nicht gespeichert werden.' });
  }
});

module.exports = router;
