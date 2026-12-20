const express = require('express');
const db = require('../services/db');
const { createDefaultState } = require('../services/watchlist-schema');
const { noStore } = require('../middleware/security');
const { createRateLimiter } = require('../middleware/rate-limit');
const {
  DUMMY_HASH,
  hashPassword,
  verifyPassword,
  setSessionCookie,
  clearSessionCookie
} = require('../services/auth');

const router = express.Router();
const usernamePattern = /^[a-zA-Z0-9._-]{3,24}$/;
const RESERVED_USERNAMES = new Set(['__proto__', 'prototype', 'constructor']);

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: 10,
  onLimit: (req, res) => res.status(429).render('pages/login', {
    error: 'Zu viele Anmeldeversuche. Bitte warte ein paar Minuten.',
    username: String(req.body?.username ?? '').trim()
  })
});

const loginUserLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: 10,
  keyGenerator: req => {
    const name = String(req.body?.username ?? '').trim().toLocaleLowerCase();
    return name ? `user:${name}` : `ip:${req.ip || 'unknown'}`;
  },
  onLimit: (req, res) => res.status(429).render('pages/login', {
    error: 'Zu viele Anmeldeversuche für dieses Konto. Bitte warte ein paar Minuten.',
    username: String(req.body?.username ?? '').trim()
  })
});

const registerLimiter = createRateLimiter({
  windowMs: 60 * 60_000,
  max: 5,
  onLimit: (req, res) => res.status(429).render('pages/register', {
    error: 'Zu viele Registrierungen. Bitte versuche es später erneut.',
    username: String(req.body?.username ?? '').trim()
  })
});

router.get('/login', noStore, (req, res) => {
  if (req.user) return res.redirect('/watchlist');
  res.render('pages/login', { error: null, username: '' });
});

router.post('/login', noStore, loginLimiter, loginUserLimiter, async (req, res) => {
  const username = String(req.body?.username ?? '').trim();
  const password = String(req.body?.password ?? '');

  if (!username || !password) {
    return res.status(400).render('pages/login', {
      error: 'Bitte Benutzername und Passwort eingeben.',
      username
    });
  }
  if (username.length > 64 || password.length > 100) {
    return res.status(401).render('pages/login', {
      error: 'Benutzername oder Passwort ist falsch.',
      username: username.slice(0, 64)
    });
  }

  try {
    const user = await db.getUserByUsername(username);
    const valid = verifyPassword(password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !valid) {
      return res.status(401).render('pages/login', {
        error: 'Benutzername oder Passwort ist falsch.',
        username
      });
    }

    setSessionCookie(res, req, { id: user.id, username: user.username });
    return res.redirect('/watchlist');
  } catch (error) {
    console.error('Login fehlgeschlagen:', error);
    return res.status(500).render('pages/login', {
      error: 'Anmeldung ist gerade nicht verfügbar.',
      username
    });
  }
});

router.get('/register', noStore, (req, res) => {
  if (req.user) return res.redirect('/watchlist');
  res.render('pages/register', { error: null, username: '' });
});

router.post('/register', noStore, registerLimiter, async (req, res) => {
  const username = String(req.body?.username ?? '').trim();
  const password = String(req.body?.password ?? '');
  const passwordConfirm = String(req.body?.passwordConfirm ?? '');

  const fail = (status, error) => res.status(status).render('pages/register', { error, username });

  if (!usernamePattern.test(username)) {
    return fail(400, 'Benutzername muss 3–24 Zeichen lang sein (Buchstaben, Zahlen, ., _, -).');
  }
  if (RESERVED_USERNAMES.has(username.toLocaleLowerCase())) {
    return fail(400, 'Dieser Benutzername ist nicht erlaubt.');
  }
  if (password.length < 8 || password.length > 100) {
    return fail(400, 'Das Passwort muss zwischen 8 und 100 Zeichen lang sein.');
  }
  if (password !== passwordConfirm) {
    return fail(400, 'Die Passwörter stimmen nicht überein.');
  }

  try {
    const user = await db.createUser({
      username,
      passwordHash: hashPassword(password),
      watchlistState: createDefaultState()
    });
    setSessionCookie(res, req, { id: user.id, username: user.username });
    return res.redirect('/watchlist');
  } catch (error) {
    if (error.code === 'USER_EXISTS') {
      return fail(409, 'Dieser Benutzername ist bereits vergeben.');
    }
    console.error('Registrierung fehlgeschlagen:', error);
    return fail(500, 'Registrierung ist gerade nicht verfügbar.');
  }
});

router.post('/logout', noStore, (req, res) => {
  clearSessionCookie(res, req);
  res.redirect('/');
});

module.exports = router;
