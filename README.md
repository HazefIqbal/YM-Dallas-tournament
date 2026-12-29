# YM Dallas Tournament Hub

Live brackets, schedules and scores for YM Dallas tournaments, with an admin portal built for scoring on a phone.

- **Site:** React, TypeScript, Vite and Tailwind CSS, hosted on GitHub Pages
- **Backend:** Supabase (PostgreSQL, Auth, Realtime)

## Try it on your computer

You need [Node.js](https://nodejs.org) 24 or newer. No Supabase account is needed for this.

```sh
npm install
npm run dev:local
```

Open http://localhost:5173. Sign in at `/#/admin` with one of these test accounts:

| Email | Password | Role |
|---|---|---|
| owner@example.com | password123 | Owner |
| scores@example.com | password123 | Scorekeeper |

This runs the real database code in memory. Everything resets when you stop it.

## Set up Supabase (once)

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste all of [`supabase/migrations/20261226000000_init.sql`](supabase/migrations/20261226000000_init.sql) and run it. Then do the same with every newer file in [`supabase/migrations`](supabase/migrations), in order.
3. Do the same with [`supabase/seed.sql`](supabase/seed.sql). It creates NYE Bash with soccer and basketball, both double elimination and unpublished.
4. Under **Authentication > Sign In / Providers**, turn off new user sign-ups. Accounts without a role can't change anything, but there is no reason to allow them.
5. Under **Authentication > Users**, choose **Add user** and create your account with a strong password. Tick **Auto confirm**.
6. Back in **SQL Editor**, make yourself the first owner:

   ```sql
   select private.make_owner('you@example.com');
   ```

7. Under **Project Settings > API Keys**, copy the project URL and the **publishable** key.

> The publishable key is meant to be public. Never put a **secret** or **service_role** key in this project: it bypasses all security.

To run your computer against the real project, copy `.env.example` to `.env.local`, fill in both values, and run `npm run dev`.

## Deploy to GitHub Pages (once)

1. Push this project to a GitHub repository.
2. **Settings > Pages > Source:** choose **GitHub Actions**.
3. Put the Supabase URL and publishable key in `.env.production` and commit it.
4. **Actions > Test and deploy > Run workflow**.

After that, every push to `main` is tested and deployed. Page addresses look like `https://<user>.github.io/<repo>/#/t/nye-soccer`. The `#` lets links and refreshes work on GitHub Pages.

## Add organizers

1. In Supabase, **Authentication > Users > Add user**. Give the person their password; they can change it under **Account**.
2. In the admin portal, open **People**, enter the same email and choose a role.

| | Owner | Scorekeeper |
|---|---|---|
| Scores, corrections, game times | Yes | Yes |
| Teams, brackets, settings, publishing | Yes | No |
| Events and people | Yes | No |

If someone forgets their password, set a new one in Supabase under **Authentication > Users**.

## Run a tournament

1. **Teams:** paste the list, order or randomize the seeds, and save.
2. **Bracket:** check the preview, then choose **Use this bracket**.
3. **Schedule:** choose the first game time and fill the rest automatically.
4. **Publish**, then **Share** for the link and QR code.
5. **Scores:** tap a game, start it, and tap points as they happen. Each tap saves. **Finish** moves the teams on.

**Venue display** on the tournament page is the full-screen view for a TV or projector.

**Fixing a mistake:** open the finished game, change the score and save. If that changes who won and later games were already played, you'll see which results will be cleared before anything happens.

**Ties:** a tied game can't finish until you enter penalties (soccer), add overtime points, or choose the winner. For a no-show, start the game, leave it 0-0 and choose the winner.

**Group stage:** under **Settings > Format**, choose **Groups, then playoffs** and set the number of groups and the games per team. The **Bracket** tab shows how long it all takes before you save. Group games can end in a draw. When the groups finish, or when time is short, choose **Set up playoffs**: finished games count, and unplayed group games are dropped.

**Changing things part-way:** the **Bracket** tab lets owners change who plays in a game that has not started, add or remove group games, and **Redraw remaining games** as a shorter single-elimination bracket. Finished results are kept. Fill in the schedule again after redrawing.

**Practice:** choose **Create demo** at the bottom of the admin home page.

## Next event

No code changes are needed. In **Events**, create the event and feature it. Then create its tournaments. Finished tournaments stay under **History**.

## Maintenance

- **Rebrand:** colors and fonts are at the top of `src/theme/theme.css`, the logo is in `src/theme/logo-paths.ts`, and the name and time zone are in `src/theme/brand.ts`.
- **Database changes:** add a new file to `supabase/migrations`; don't edit one that has already been run. Run it in the SQL Editor.
- **Before an event:** Supabase pauses free projects that sit idle. Open the site a few days ahead, and choose **Restore** in the Supabase dashboard if it's paused.
- **Backups:** export each tournament's results from its page after the event.

### Tests

```sh
npm test           # bracket engine, plus database rules on real Postgres
npm run test:e2e   # the whole site in Chrome, each test file in parallel
npm run typecheck
```

### Where things are

```
src/engine/       Bracket and group generation, standings, layout, scheduling. No UI or network code.
src/features/     public pages, bracket, admin portal, venue display
src/components/   shared interface parts
src/lib/          Supabase client, API calls, live updates
src/theme/        brand tokens and logo
supabase/         database schema, security rules, starting data
tests/            engine, database and browser tests
```

### How it stays correct

- The browser can only read tables. Every change goes through a database function that checks the person's role.
- The app builds a bracket, and the database checks it before storing it.
- `redraw_bracket` replaces only unplayed games, and refuses if a game is live or a result came in after the page loaded.
- `score_match` saves the score, moves teams on, updates the tournament and writes the log in one transaction.
- Every match has a version number. A save based on an old version is refused, so two people can't overwrite each other.
- Any change touches the tournament's row, and Realtime tells open pages to reload. Pages also check every 60 seconds, or every 10 if the live connection drops.

## Known limits

- 2 to 64 teams for single elimination, 3 to 64 for double.
- Scoring needs an internet connection. If a save fails, the score stays on screen with a button to retry.
- In double elimination, some rematches can't be avoided.
