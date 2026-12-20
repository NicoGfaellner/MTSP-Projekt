const fs = require('node:fs/promises');
const path = require('node:path');

const localDbPath = path.join(__dirname, '..', '..', 'data-local', 'db.json');

function hasCosmosConfig() {
  return Boolean(
    process.env.COSMOS_CONNECTION_STRING ||
    (process.env.COSMOS_ENDPOINT && process.env.COSMOS_KEY)
  );
}

const mode = hasCosmosConfig() ? 'cosmos' : 'local';

function normalizeUserId(username) {
  return String(username || '').trim().toLocaleLowerCase();
}

function createUserExistsError() {
  const error = new Error('Dieser Benutzername ist bereits vergeben.');
  error.code = 'USER_EXISTS';
  return error;
}

let containerPromise = null;

async function getCosmosContainer() {
  if (!containerPromise) {
    containerPromise = (async () => {
      const { CosmosClient } = require('@azure/cosmos');
      const client = process.env.COSMOS_CONNECTION_STRING
        ? new CosmosClient(process.env.COSMOS_CONNECTION_STRING)
        : new CosmosClient({
            endpoint: process.env.COSMOS_ENDPOINT,
            key: process.env.COSMOS_KEY
          });

      const databaseId = process.env.COSMOS_DATABASE || 'watchdeck';
      const containerId = process.env.COSMOS_CONTAINER || 'users';
      const { database } = await client.databases.createIfNotExists({ id: databaseId });
      const { container } = await database.containers.createIfNotExists({
        id: containerId,
        partitionKey: { paths: ['/id'] }
      });
      return container;
    })().catch(error => {
      containerPromise = null;
      throw error;
    });
  }
  return containerPromise;
}

let localWriteChain = Promise.resolve();

async function readLocalDb() {
  try {
    const raw = await fs.readFile(localDbPath, 'utf8');
    const parsed = JSON.parse(raw);
    const users = parsed && typeof parsed.users === 'object' && parsed.users !== null
      ? Object.assign(Object.create(null), parsed.users)
      : Object.create(null);
    return { users };
  } catch (error) {
    if (error.code === 'ENOENT') return { users: Object.create(null) };
    throw error;
  }
}

async function writeLocalDb(data) {
  await fs.mkdir(path.dirname(localDbPath), { recursive: true });
  await fs.writeFile(localDbPath, JSON.stringify(data, null, 2), 'utf8');
}

function serializeLocalWrite(fn) {
  const run = localWriteChain.then(fn, fn);
  localWriteChain = run.catch(() => {});
  return run;
}

async function getUserByUsername(username) {
  const id = normalizeUserId(username);
  if (!id) return null;

  if (mode === 'cosmos') {
    const container = await getCosmosContainer();
    try {
      const { resource } = await container.item(id, id).read();
      return resource || null;
    } catch (error) {
      if (error.code === 404 || error.statusCode === 404) return null;
      throw error;
    }
  }

  const db = await readLocalDb();
  return Object.hasOwn(db.users, id) ? db.users[id] : null;
}

async function createUser({ username, passwordHash, watchlistState }) {
  const cleanName = String(username || '').trim();
  const id = normalizeUserId(cleanName);
  const now = new Date().toISOString();
  const doc = {
    id,
    username: cleanName,
    passwordHash,
    createdAt: now,
    updatedAt: now,
    watchlistState
  };

  if (mode === 'cosmos') {
    const container = await getCosmosContainer();
    try {
      const { resource } = await container.items.create(doc);
      return resource;
    } catch (error) {
      if (error.code === 409 || error.statusCode === 409) throw createUserExistsError();
      throw error;
    }
  }

  return serializeLocalWrite(async () => {
    const db = await readLocalDb();
    if (Object.hasOwn(db.users, id)) throw createUserExistsError();
    db.users[id] = doc;
    await writeLocalDb(db);
    return doc;
  });
}

async function updateWatchlistState(userId, watchlistState) {
  const id = normalizeUserId(userId);
  if (!id) return null;

  if (mode === 'cosmos') {
    const container = await getCosmosContainer();
    try {
      const { resource } = await container.item(id, id).read();
      if (!resource) return null;
      resource.watchlistState = watchlistState;
      resource.updatedAt = new Date().toISOString();
      const { resource: updated } = await container.item(id, id).replace(resource);
      return updated;
    } catch (error) {
      if (error.code === 404 || error.statusCode === 404) return null;
      throw error;
    }
  }

  return serializeLocalWrite(async () => {
    const db = await readLocalDb();
    const user = Object.hasOwn(db.users, id) ? db.users[id] : null;
    if (!user) return null;
    user.watchlistState = watchlistState;
    user.updatedAt = new Date().toISOString();
    await writeLocalDb(db);
    return user;
  });
}

module.exports = {
  mode,
  normalizeUserId,
  getUserByUsername,
  createUser,
  updateWatchlistState
};
