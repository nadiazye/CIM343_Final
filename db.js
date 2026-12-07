const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const data = require('./data/recipes.json');

const db = new Database(process.env.DB_PATH || path.join(__dirname, 'pantry.db'));
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS ingredients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  category TEXT DEFAULT 'other',
  is_staple INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT UNIQUE NOT NULL,
  cuisine TEXT,
  cook_time_minutes INTEGER,
  servings INTEGER,
  calories INTEGER,
  protein INTEGER,
  instructions TEXT
);
CREATE TABLE IF NOT EXISTS recipe_ingredients (
  recipe_id INTEGER NOT NULL REFERENCES recipes(id),
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id),
  PRIMARY KEY (recipe_id, ingredient_id)
);
CREATE TABLE IF NOT EXISTS pantry_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id),
  quantity TEXT,
  expires_on TEXT,
  UNIQUE (user_id, ingredient_id)
);
CREATE TABLE IF NOT EXISTS favorites (
  user_id INTEGER NOT NULL REFERENCES users(id),
  recipe_id INTEGER NOT NULL REFERENCES recipes(id),
  saved_at TEXT DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, recipe_id)
);
CREATE TABLE IF NOT EXISTS shopping_list_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id),
  checked INTEGER DEFAULT 0,
  UNIQUE (user_id, ingredient_id)
);
CREATE TABLE IF NOT EXISTS cook_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  recipe_id INTEGER NOT NULL REFERENCES recipes(id),
  cooked_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ri_ingredient ON recipe_ingredients(ingredient_id);
CREATE INDEX IF NOT EXISTS idx_pantry_user ON pantry_items(user_id);
`);

const normalize = (s) => String(s).toLowerCase().trim().replace(/\s+/g, ' ');

function getOrCreateIngredient(name) {
  name = normalize(name);
  const row = db.prepare('SELECT id FROM ingredients WHERE name = ?').get(name);
  if (row) return row.id;
  const info = db.prepare('INSERT INTO ingredients (name, category, is_staple) VALUES (?, ?, ?)')
    .run(name, data.categories[name] || 'other', data.staples.includes(name) ? 1 : 0);
  return Number(info.lastInsertRowid);
}

// Seed recipes (safe to run on every start)
const insertRecipe = db.prepare(`INSERT OR IGNORE INTO recipes
  (title, cuisine, cook_time_minutes, servings, calories, protein, instructions)
  VALUES (?, ?, ?, ?, ?, ?, ?)`);
const linkIngredient = db.prepare('INSERT OR IGNORE INTO recipe_ingredients VALUES (?, ?)');
db.transaction(() => {
  for (const r of data.recipes) {
    insertRecipe.run(r.title, r.cuisine, r.minutes, r.servings, r.calories, r.protein, r.steps);
    const id = db.prepare('SELECT id FROM recipes WHERE title = ?').get(r.title).id;
    for (const ing of r.ingredients) linkIngredient.run(id, getOrCreateIngredient(ing));
  }
})();

// Demo account so the app is never empty (Render's free disk resets on restart)
const DEMO_EMAIL = 'demo@pantrymatch.app';
if (!db.prepare('SELECT 1 FROM users WHERE email = ?').get(DEMO_EMAIL)) {
  const uid = Number(db.prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)')
    .run(DEMO_EMAIL, bcrypt.hashSync('demo1234', 10)).lastInsertRowid);
  const add = db.prepare(`INSERT OR IGNORE INTO pantry_items (user_id, ingredient_id, quantity, expires_on)
                          VALUES (?, ?, ?, ?)`);
  const items = [['rice', '2 cups', null], ['milk', '1 carton', null], ['cereal', '1 box', null],
                 ['eggs', '6', 2], ['bread', '1 loaf', 3]];
  for (const [name, qty, days] of items) {
    const exp = days == null ? null
      : db.prepare(`SELECT date('now', '+' || ? || ' days') AS d`).get(days).d;
    add.run(uid, getOrCreateIngredient(name), qty, exp);
  }
}

// Ranking query: percent of a recipe's ingredients the user already has.
// Staples (salt, oil, water...) always count as owned. Ties favor recipes that
// use ingredients about to expire.
const MATCH_SQL = `
SELECT r.id, r.title, r.cuisine, r.cook_time_minutes, r.calories,
       COUNT(*) AS total,
       SUM(CASE WHEN p.id IS NOT NULL OR i.is_staple = 1 THEN 1 ELSE 0 END) AS owned,
       SUM(CASE WHEN p.expires_on IS NOT NULL AND p.expires_on <= date('now', '+3 days') THEN 1 ELSE 0 END) AS expiring,
       EXISTS(SELECT 1 FROM favorites f WHERE f.recipe_id = r.id AND f.user_id = @uid) AS is_fav
FROM recipes r
JOIN recipe_ingredients ri ON ri.recipe_id = r.id
JOIN ingredients i ON i.id = ri.ingredient_id
LEFT JOIN pantry_items p ON p.ingredient_id = i.id AND p.user_id = @uid
WHERE (@q = '' OR r.title LIKE '%' || @q || '%')
  AND (@cuisine = '' OR r.cuisine = @cuisine)
  AND (@maxTime IS NULL OR r.cook_time_minutes <= @maxTime)
GROUP BY r.id
HAVING (@fav = 0 OR is_fav = 1)
ORDER BY (1.0 * owned / total) DESC, expiring DESC, (total - owned) ASC, r.title`;

function matchRecipes(uid, f = {}) {
  const rows = db.prepare(MATCH_SQL).all({
    uid, q: f.q || '', cuisine: f.cuisine || '',
    maxTime: f.maxTime || null, fav: f.fav ? 1 : 0,
  });
  return rows.map((r) => ({
    ...r,
    missing: r.total - r.owned,
    ready: r.owned === r.total,
    pct: Math.round((100 * r.owned) / r.total),
  }));
}

module.exports = { db, normalize, getOrCreateIngredient, matchRecipes };
