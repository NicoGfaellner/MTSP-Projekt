const express = require('express');
const db = require('../services/db');
const { clearSessionCookie } = require('../services/auth');
const { normalizeState } = require('../services/watchlist-schema');

const router = express.Router();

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

router.put('/api/watchlist', async (req, res) => {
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
