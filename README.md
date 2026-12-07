# CIM343_Final

The final project for the CIM 343 - Front End Fundamentals course at the University of Miami, was a project where students had to create a data driven web application.

# Pantry Match

**CIM 343 Front End Fundamentals: Final Project**
**Nadia Rodriguez**

My project is the app named, Pantry Match, it is a web app where you enter the ingredients you already have and get every recipe ranked by how much of it you can make right now. The top of the list is what you can cook without shopping. The bottom is what needs a trip to the store.

> **Example:** A pantry with rice, milk, cereal, eggs, and bread puts "Bowl of cereal with milk" and "Rice and eggs" at 100%. "Breaded chicken sandwich" lands lower, because the chicken and flour are missing.

---

## Quick Links for Grading

| What | Where |
|---|---|
| Live app (Render) | **https://pantry-match.onrender.com/** |
| Demo video | [zoom.mp4](zoom.mp4) |
| Wireframes and user flow | [docs/wireframes-and-user-flow.md](docs/wireframes-and-user-flow.md) |
| Demo login | `demo@pantrymatch.app` / `demo1234` |

The live app runs on Render's free tier. If it has been idle, the first page load can take 30 to 60 seconds while the server wakes up.

---

## Table of Contents

1. [Rubric Map](#1-rubric-map)
2. [Project Structure](#2-project-structure)
3. [File-by-File Guide](#3-file-by-file-guide)
4. [How the Recipe Matching Works](#4-how-the-recipe-matching-works)
5. [Database Design](#5-database-design)
6. [Run It Locally](#6-run-it-locally)
7. [Known Limitations](#7-known-limitations)
8. [Demo Video](#8-demo-video)

---

## 1. Rubric Map

| Rubric item | Where to find it |
|---|---|
| **Interface design:** layout, visuals, responsive, semantic HTML | `views/layouts/main.handlebars` (semantic `header`, `nav`, `main`, `footer`, skip link), `public/style.css` (responsive grid, dark mode support) |
| **Wireframes and user flow** | `docs/wireframes-and-user-flow.md` |
| **Express basics:** routes, middleware, server | `server.js` (sessions, body parsing, static files, auth guard, 404 and 500 handlers) |
| **Deployment on Render** | `render.yaml`, live URL above |
| **Database integration** | `db.js` (SQLite, 8 tables, seed data, ranking query) |
| **Visualization** | Match rings on recipe cards, stacked "ready / missing 1-2 / shopping trip" bar on the Recipes page, doughnut chart on the Pantry page |
| **Storytelling** | Landing page example, pantry stats row, plain-language match labels such as "Ready to cook" and "Need 2 more" |
| **Innovation** | Expiring-ingredient tracking, "I cooked this" log, staples treated as always owned |
| **Originality** | Starts from your pantry instead of from a recipe search |
| **Demo and explanation** | [zoom.mp4](zoom.mp4) |

---

## 2. Project Structure

```
CIM343_Final/
├── server.js                  Express app: routes and middleware
├── db.js                      Database schema, seed data, ranking query
├── package.json               Dependencies and start script
├── render.yaml                Render deployment settings
├── README.md                  This file
├── .gitignore                 Files Git should not track
├── data/
│   └── recipes.json           Recipe, ingredient, and category seed data
├── public/                    Files served directly to the browser
│   ├── style.css              All styling
│   └── pantry-chart.js        Draws the pantry doughnut chart
├── views/                     Handlebars templates
│   ├── layouts/
│   │   └── main.handlebars    Page shell: header, nav, footer
│   ├── partials/
│   │   └── recipeCard.handlebars   Reusable recipe card
│   ├── landing.handlebars     Home page for logged-out visitors
│   ├── auth.handlebars        Register and log in form
│   ├── pantry.handlebars      Pantry manager
│   ├── recipes.handlebars     Ranked recipe list
│   ├── recipe.handlebars      Single recipe page
│   ├── shopping.handlebars    Shopping list
│   └── error.handlebars       404 and 500 pages
└── docs/
    └── wireframes-and-user-flow.md
```

---

## 3. File-by-File Guide

### `server.js`: the Express application

Sets up the server, then defines every route. Helper functions and middleware:

| Name | What it does |
|---|---|
| `engine(...)` setup | Registers Handlebars as the template engine and sets the default layout to `main`. |
| `json` helper | Turns data into safe JSON for the pantry chart. It escapes `<` so user data cannot break out of a script tag. |
| `express.urlencoded` | Reads submitted form data into `req.body`. |
| `express.static` | Serves everything in `public/` (CSS and the chart script). |
| `session(...)` | Keeps users logged in with a cookie that lasts 7 days. |
| Locals middleware | Makes `user` and a one-time `flash` message available to every template. |
| `flash(req, msg)` | Stores a short message (like "Added 2 missing ingredients") to show on the next page. |
| `requireAuth` | Sends logged-out visitors to `/login` before they reach a protected page. |
| `recipeIngredients(recipeId, uid)` | Returns a recipe's ingredients and marks each as owned or missing for the current user. Used by the recipe page and the shopping list. |
| 404 and 500 handlers | Show a friendly error page instead of a stack trace. |

### `db.js`: the database layer

Runs when the server starts.

| Name | What it does |
|---|---|
| Schema (`db.exec`) | Creates the 8 tables and 2 indexes if they do not exist. |
| `normalize(s)` | Lowercases, trims, and collapses spaces so "  Eggs " and "eggs" are the same ingredient. |
| `getOrCreateIngredient(name)` | Finds an ingredient by name, or adds it with its category and staple flag. Returns its id. |
| Recipe seeding | Loads every recipe from `data/recipes.json` on startup. Safe to run repeatedly because it uses `INSERT OR IGNORE`. |
| Demo account seeding | Creates `demo@pantrymatch.app` with rice, milk, cereal, eggs, and bread. Eggs and bread get near expiration dates to show the "use soon" feature. |
| `MATCH_SQL` | The ranking query (explained in section 4). |
| `matchRecipes(uid, filters)` | Runs `MATCH_SQL` for a user and adds `missing`, `ready`, and `pct` (percent) to each recipe. |

### `data/recipes.json`: seed data

Holds 21 recipes (title, cuisine, minutes, servings, calories, protein, steps, ingredient list), a map of ingredient categories (produce, dairy, grains, and so on), and the list of **staples** (salt, pepper, water, oils) that count as always owned.

### `public/style.css`: styling

One stylesheet for the whole site. It uses CSS variables for colors, a responsive grid for recipe cards, a CSS `conic-gradient` for the match rings, and a dark-mode palette that follows the user's system setting. A visible keyboard focus outline and a "skip to content" link support accessibility.

### `public/pantry-chart.js`: the pantry chart

Reads the category labels and counts from `data-` attributes on its own script tag and draws a Chart.js doughnut chart of pantry items by category.

### `views/`: Handlebars templates

| File | Page | What it shows |
|---|---|---|
| `layouts/main.handlebars` | Every page | Header with navigation (different links for logged-in and logged-out users), flash messages, page content, and footer. |
| `partials/recipeCard.handlebars` | Recipes list | One card: match ring, title, cuisine, time, calories, and badges for "Ready to cook", "Need N more", "Uses expiring item", and "Saved". |
| `landing.handlebars` | `/` (logged out) | The pitch, the rice-and-eggs example, demo login, and how it works. |
| `auth.handlebars` | `/login`, `/register` | One template that switches between log in and create account. |
| `pantry.handlebars` | `/pantry` | Stats row, add-ingredient form, doughnut chart, and the ingredient list with quantity editing and removal. |
| `recipes.handlebars` | `/recipes` | The ranked list, the summary bar, and search, cuisine, and time filters. |
| `recipe.handlebars` | `/recipes/:id` | Owned vs missing ingredients, steps, nutrition, and the favorite, cooked, and shopping list buttons. |
| `shopping.handlebars` | `/shopping` | Checklist of missing ingredients, with a button to move checked items to the pantry. |
| `error.handlebars` | 404 and 500 | Error message and a link home. |

### `render.yaml` and `package.json`

`render.yaml` tells Render how to build and start the app (`npm install`, then `npm start`) and which Node version to use. `package.json` lists the dependencies and defines `npm start`.

---

## 4. How the Recipe Matching Works

The core of the app is a single SQL query (`MATCH_SQL` in `db.js`).

1. For every recipe, count its ingredients (`total`).
2. Count how many the user owns (`owned`). An ingredient counts as owned if it is in the user's pantry **or** it is a staple such as salt or oil.
3. Match percent = `owned / total`.
4. Sort by match percent (highest first). Ties go to recipes that use ingredients **expiring within 3 days**, then to recipes with the fewest missing ingredients.

This turns the pantry into a ranked list without any extra work for the user. Search, cuisine, and cooking-time filters and the favorites view use the same query with extra conditions.

---

## 5. Database Design

| Table | Purpose |
|---|---|
| `users` | Email and hashed password. |
| `ingredients` | Every ingredient name, with a category and a staple flag. |
| `recipes` | Title, cuisine, time, servings, calories, protein, and steps. |
| `recipe_ingredients` | Links recipes to ingredients (many to many). |
| `pantry_items` | A user's ingredients, with quantity and optional expiration date. |
| `favorites` | Recipes a user saved. |
| `shopping_list_items` | Missing ingredients a user plans to buy, with a checked flag. |
| `cook_log` | A record each time a user marks a recipe as cooked. |

Every user-owned table is filtered by the logged-in user's id, so one user cannot see or change another user's data.

---

## 6. Run It Locally

You need **Node.js 22** (installing through [nvm](https://github.com/nvm-sh/nvm) is the easiest way). Newer Node versions may fail to install `better-sqlite3`.

```bash
nvm install 22
nvm use 22
npm install
npm start
```

Open http://localhost:3000 and log in with `demo@pantrymatch.app` / `demo1234`.

The database file `pantry.db` is created automatically on first run.

---

## 7. Known Limitations

- Ingredient matching uses exact names, so "roma tomatoes" does not match "tomato". An alias table would fix this.
- Forms do not have CSRF protection.
- Sessions are held in memory, so users are logged out when the server restarts.
- Accounts created on the live site do not survive a restart on Render's free tier.
- Nutrition numbers are approximate.

Possible next steps: import recipes from an API such as TheMealDB, add ingredient substitutions, and add a meal planner.

---

## 8. Demo Video

[**Watch the demo video: zoom.mp4**](zoom.mp4)

The video walks through the idea, the main pages, the ranking logic, and the design choices.