const path = require('path');
const express = require('express');
const session = require('express-session');
const { engine } = require('express-handlebars');
const bcrypt = require('bcryptjs');
const { db, normalize, getOrCreateIngredient, matchRecipes } = require('./db');

const app = express();

// ---------- Handlebars ----------
app.engine('hbs', engine({
  extname: '.hbs',
  defaultLayout: 'main',
  helpers: {
    // Safe JSON for inline <script> data (escapes "<" so "</script>" cannot break out)
    json: (v) => JSON.stringify(v).replace(/</g, '\\u003c'),
  },
}));
app.set('view engine', 'hbs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1); // Render terminates HTTPS in front of the app

// ---------- middleware ----------
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 7 * 24 * 60 * 60 * 1000 },
}));
app.use((req, res, next) => {
  res.locals.user = req.session.userId ? { id: req.session.userId, email: req.session.email } : null;
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  next();
});

const flash = (req, msg) => { req.session.flash = msg; };
const requireAuth = (req, res, next) =>
  req.session.userId ? next() : res.redirect('/login');

// ---------- auth ----------
app.get('/', (req, res) =>
  req.session.userId ? res.redirect('/recipes') : res.render('landing', { title: 'Cook what you already have' }));

app.get('/register', (req, res) => res.render('auth', { title: 'Create account', isRegister: true }));
app.post('/register', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!email || password.length < 6) {
    flash(req, 'Enter an email and a password of at least 6 characters.');
    return res.redirect('/register');
  }
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
    flash(req, 'That email is already registered. Try logging in.');
    return res.redirect('/register');
  }
  const info = db.prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)')
    .run(email, bcrypt.hashSync(password, 10));
  req.session.userId = Number(info.lastInsertRowid);
  req.session.email = email;
  res.redirect('/pantry');
});

app.get('/login', (req, res) => res.render('auth', { title: 'Log in', isRegister: false }));
app.post('/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (u && bcrypt.compareSync(String(req.body.password || ''), u.password_hash)) {
    req.session.userId = u.id;
    req.session.email = u.email;
    return res.redirect('/recipes');
  }
  flash(req, 'Email or password is incorrect.');
  res.redirect('/login');
});

app.post('/logout', (req, res) => req.session.destroy(() => res.redirect('/')));

// ---------- pantry ----------
app.get('/pantry', requireAuth, (req, res) => {
  const uid = req.session.userId;
  const items = db.prepare(`
    SELECT p.id, i.name, i.category, p.quantity, p.expires_on,
           CASE WHEN p.expires_on IS NOT NULL AND p.expires_on <= date('now', '+3 days') THEN 1 ELSE 0 END AS expiring
    FROM pantry_items p JOIN ingredients i ON i.id = p.ingredient_id
    WHERE p.user_id = ? ORDER BY expiring DESC, i.category, i.name`).all(uid);
  const byCategory = db.prepare(`
    SELECT i.category, COUNT(*) AS n FROM pantry_items p
    JOIN ingredients i ON i.id = p.ingredient_id
    WHERE p.user_id = ? GROUP BY i.category`).all(uid);
  const suggestions = db.prepare('SELECT name FROM ingredients ORDER BY name').all();
  const cooked = db.prepare('SELECT COUNT(*) AS n FROM cook_log WHERE user_id = ?').get(uid).n;
  res.render('pantry', {
    title: 'My pantry', items, suggestions, cooked,
    hasItems: items.length > 0,
    itemCount: items.length,
    ready: matchRecipes(uid).filter((m) => m.ready).length,
    expiring: items.filter((i) => i.expiring).length,
    chartLabels: byCategory.map((c) => c.category),
    chartValues: byCategory.map((c) => c.n),
  });
});

app.post('/pantry', requireAuth, (req, res) => {
  const name = normalize(req.body.name || '');
  if (name) {
    db.prepare(`INSERT INTO pantry_items (user_id, ingredient_id, quantity, expires_on)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(user_id, ingredient_id)
                DO UPDATE SET quantity = excluded.quantity, expires_on = excluded.expires_on`)
      .run(req.session.userId, getOrCreateIngredient(name),
           String(req.body.quantity || '').trim(), req.body.expires_on || null);
  }
  res.redirect('/pantry');
});

app.post('/pantry/:id/quantity', requireAuth, (req, res) => {
  db.prepare('UPDATE pantry_items SET quantity = ? WHERE id = ? AND user_id = ?')
    .run(String(req.body.quantity || '').trim(), req.params.id, req.session.userId);
  res.redirect('/pantry');
});

app.post('/pantry/:id/delete', requireAuth, (req, res) => {
  db.prepare('DELETE FROM pantry_items WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.session.userId);
  res.redirect('/pantry');
});

// ---------- recipes ----------
app.get('/recipes', requireAuth, (req, res) => {
  const f = {
    q: String(req.query.q || '').trim(),
    cuisine: String(req.query.cuisine || ''),
    maxTime: parseInt(req.query.max_time, 10) || null,
    fav: !!req.query.fav,
  };
  const recipes = matchRecipes(req.session.userId, f);
  const cuisines = db.prepare('SELECT DISTINCT cuisine FROM recipes ORDER BY cuisine').all()
    .map((r) => ({ name: r.cuisine, selected: r.cuisine === f.cuisine }));
  const tiers = {
    ready: recipes.filter((r) => r.missing === 0).length,
    close: recipes.filter((r) => r.missing >= 1 && r.missing <= 2).length,
    far: recipes.filter((r) => r.missing >= 3).length,
  };
  res.render('recipes', {
    title: f.fav ? 'Favorites' : 'Recipes',
    heading: f.fav ? 'Favorite recipes' : 'Recipes you can make',
    recipes, hasRecipes: recipes.length > 0, cuisines, f, tiers,
  });
});

function recipeIngredients(recipeId, uid) {
  return db.prepare(`
    SELECT i.id, i.name, i.is_staple,
           (p.id IS NOT NULL OR i.is_staple = 1) AS owned,
           (p.expires_on IS NOT NULL AND p.expires_on <= date('now', '+3 days')) AS expiring
    FROM recipe_ingredients ri
    JOIN ingredients i ON i.id = ri.ingredient_id
    LEFT JOIN pantry_items p ON p.ingredient_id = i.id AND p.user_id = ?
    WHERE ri.recipe_id = ? ORDER BY owned DESC, i.name`).all(uid, recipeId);
}

app.get('/recipes/:id', requireAuth, (req, res, next) => {
  const uid = req.session.userId;
  const r = db.prepare('SELECT * FROM recipes WHERE id = ?').get(req.params.id);
  if (!r) return next();
  const ings = recipeIngredients(r.id, uid);
  res.render('recipe', {
    title: r.title, r, ings,
    anyMissing: ings.some((i) => !i.owned),
    steps: r.instructions.split(/(?<=\.)\s+/),
    isFav: !!db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND recipe_id = ?').get(uid, r.id),
    timesCooked: db.prepare('SELECT COUNT(*) AS n FROM cook_log WHERE user_id = ? AND recipe_id = ?').get(uid, r.id).n,
  });
});

app.post('/recipes/:id/favorite', requireAuth, (req, res) => {
  const uid = req.session.userId;
  const del = db.prepare('DELETE FROM favorites WHERE user_id = ? AND recipe_id = ?').run(uid, req.params.id);
  if (del.changes === 0) db.prepare('INSERT INTO favorites (user_id, recipe_id) VALUES (?, ?)').run(uid, req.params.id);
  res.redirect(`/recipes/${req.params.id}`);
});

app.post('/recipes/:id/cook', requireAuth, (req, res) => {
  db.prepare('INSERT INTO cook_log (user_id, recipe_id) VALUES (?, ?)').run(req.session.userId, req.params.id);
  flash(req, 'Logged as cooked. Update your pantry to remove what you used up.');
  res.redirect('/pantry');
});

// ---------- shopping list ----------
app.get('/shopping', requireAuth, (req, res) => {
  const items = db.prepare(`
    SELECT s.id, i.name, s.checked FROM shopping_list_items s
    JOIN ingredients i ON i.id = s.ingredient_id
    WHERE s.user_id = ? ORDER BY s.checked, i.name`).all(req.session.userId);
  res.render('shopping', { title: 'Shopping list', items, hasItems: items.length > 0 });
});

app.post('/shopping/add/:recipeId', requireAuth, (req, res) => {
  const uid = req.session.userId;
  const missing = recipeIngredients(req.params.recipeId, uid).filter((i) => !i.owned);
  const ins = db.prepare('INSERT OR IGNORE INTO shopping_list_items (user_id, ingredient_id) VALUES (?, ?)');
  db.transaction(() => missing.forEach((m) => ins.run(uid, m.id)))();
  flash(req, `Added ${missing.length} missing ingredient(s) to your shopping list.`);
  res.redirect('/shopping');
});

app.post('/shopping/:id/toggle', requireAuth, (req, res) => {
  db.prepare('UPDATE shopping_list_items SET checked = 1 - checked WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.session.userId);
  res.redirect('/shopping');
});

app.post('/shopping/bought', requireAuth, (req, res) => {
  const uid = req.session.userId;
  db.transaction(() => {
    db.prepare(`INSERT OR IGNORE INTO pantry_items (user_id, ingredient_id)
                SELECT user_id, ingredient_id FROM shopping_list_items WHERE user_id = ? AND checked = 1`).run(uid);
    db.prepare('DELETE FROM shopping_list_items WHERE user_id = ? AND checked = 1').run(uid);
  })();
  res.redirect('/shopping');
});

// ---------- errors ----------
app.use((req, res) => res.status(404).render('error', { title: 'Not found', message: 'That page does not exist.' }));
app.use((err, req, res, _next) => {
  console.error(err);
  res.status(500).render('error', { title: 'Something went wrong', message: 'Please try again.' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Pantry Match running on http://localhost:${PORT}`));
