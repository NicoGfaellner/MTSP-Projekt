const express = require('express');
const db = require('../services/db');
const { createDefaultState } = require('../services/watchlist-schema');
const {
  hashPassword,
  verifyPassword,
  setSessionCookie,
  clearSessionCookie
} = require('../services/auth');

const router = express.Router();
const usernamePattern = /^[a-zA-Z0-9._-]{3,24}$/;

router.get('/login', (req, res) => {
  if (req.user) return res.redirect('/watchlist');
  res.render('pages/login', { error: null, username: '' });
});

router.post('/login', async (req, res) => {
  const username = String(req.body?.username ?? '').trim();
  const password = String(req.body?.password ?? '');

  if (!username || !password) {
    return res.status(400).render('pages/login', {
      error: 'Bitte Benutzername und Passwort eingeben.',
      username
    });
  }

  try {
    const user = await db.getUserByUsername(username);
    if (!user || !verifyPassword(password, user.passwordHash)) {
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

router.get('/register', (req, res) => {
  if (req.user) return res.redirect('/watchlist');
  res.render('pages/register', { error: null, username: '' });
});

router.post('/register', async (req, res) => {
  const username = String(req.body?.username ?? '').trim();
  const password = String(req.body?.password ?? '');
  const passwordConfirm = String(req.body?.passwordConfirm ?? '');

  const fail = (status, error) => res.status(status).render('pages/register', { error, username });

  if (!usernamePattern.test(username)) {
    return fail(400, 'Benutzername muss 3–24 Zeichen lang sein (Buchstaben, Zahlen, ., _, -).');
  }
  if (password.length < 6 || password.length > 100) {
    return fail(400, 'Das Passwort muss zwischen 6 und 100 Zeichen lang sein.');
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

router.post('/logout', (req, res) => {
  clearSessionCookie(res, req);
  res.redirect('/');
});

module.exports = router;
