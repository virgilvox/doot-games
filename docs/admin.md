# Admin console

A small, auth-gated operations surface at `/admin` for the people who run a Doot
instance. It is read-mostly metrics plus a handful of moderation actions. It never
touches live room state (that lives on the relay); it only reads and edits the durable
store (accounts, game definitions, decks) and a few historical counters.

## Who is an admin

Two sources (`apps/web/server/utils/admin.ts`):

1. **The first account ever created** is auto-promoted to `role='admin'`, exactly once,
   forever. This is the primary mechanism: stand up Doot, make the first account, and
   it's the admin. See "First-admin bootstrap" below.
2. **`DOOT_ADMIN_EMAILS`** - an optional comma-separated env allowlist override. It
   always grants admin to those emails (with no DB write, so the owner can't be locked
   out, and is immune to bans), and it tells the bootstrap WHICH account to promote when
   more than one already exists (precise operator control). **Only a VERIFIED email
   counts.** Without that, anyone who signed up first with a listed address that had not
   registered yet became admin. Sign-up does no email verification, so an account is
   verified by completing a password reset (the emailed link proves the inbox), which
   sets `emailVerified` and re-runs the bootstrap. On a fresh deployment: sign up with
   the listed address, then use "Forgot password" once.

Promotions after that are made from the console (stored as `user.role='admin'`).

Every `/api/admin/*` route calls `requireAdmin(event)` (401 signed-out, 403 not-admin).
The `/admin` page and the nav link only reflect `/api/admin/me`; they are cosmetic and
never grant access. Authorization is enforced on the server, always.

## First-admin bootstrap

`ensureFirstAdmin` (in `server/utils/admin-repo.ts`) runs at startup (end of the
`auth-migrate` plugin) and after every sign-up, and promotes the first account to admin
**exactly once ever**, guarded by a durable marker in the `app_meta` table:

- If the marker is set -> do nothing (already bootstrapped).
- Else if any account is already an admin -> just set the marker; never auto-promote.
- Else promote a target and set the marker: the earliest VERIFIED account whose email is
  in `DOOT_ADMIN_EMAILS` if set (nothing yet if none is verified; the marker stays unset),
  otherwise the single earliest-created account.
- If there are no accounts yet -> do nothing (the next sign-up gets the chance).

Because the marker persists, it never fires twice, even if that admin is later demoted
or deleted. To be precise about which account on an existing deployment, set
`DOOT_ADMIN_EMAILS` before the first boot of this code.

### Manual override (`set-admin.mjs`)

```bash
node scripts/set-admin.mjs you@example.com yourpassword   # create (if missing) + promote
node scripts/set-admin.mjs you@example.com                # promote an existing account
```

Writes to the DB at `DATABASE_URL` (defaults to the local `apps/web/.data/doot.sqlite`);
point it at production's DB to promote there. New accounts are created through better-auth
so the password uses the same argon2id hashing the app verifies against.

### Local development

The same first-account rule applies in dev: with a fresh DB (`rm -rf apps/web/.data`),
the first account you sign up becomes admin. The committed dev database ships a generic
admin `admin@doot.test` (password `dootadmin`) so you can open `/admin` immediately;
it's local-only and never exists in production.

## What the console shows

- **Overview** - users (total, new this week/month, with-handle, admins, suspended),
  games (total, published/unlisted/private, featured, total plays, new this week),
  decks, bookmarks, games-by-type, and the most-played games.
- **Users** - every account with its game/deck/play totals; promote/demote admin;
  suspend/unsuspend (with a reason shown to the user). Search by email/name/@handle.
- **Games** - every game regardless of visibility, with its owner and play count.
  Override visibility (take a game down to private), toggle the **Feature** flag, or
  delete. Sort by plays or recency; filter by visibility; search.
- **Decks** - every deck with its owner; override visibility or delete.
- **Reports** - the post-game content reports players filed from the results screen
  (see "Moderation: reports"). Filter by status (open/reviewed/dismissed/all); mark a
  report reviewed or dismissed, or reopen it. A badge on the tab and an alert card on
  Overview surface the open count.
- **Status** - operational health: the last database backup (time + object key, so
  "did the backup run?" is a glance, not an SSH) and the recent server + client errors
  captured in-memory (see "Observability" in `docs/deploy.md`). Read-only.

## Play counts

`games.play_count` and `games.last_played_at` are durable historical stats (allowed by
PRD §1), not live room state. The host pings `POST /api/games/[id]/play` once when a
saved game's room actually starts (leaves the lobby), best-effort and fire-and-forget;
templates and abandoned lobbies don't count. A PRIVATE game only counts when its signed-in
owner hosts it, since the ping needs no account. The per-IP write rate limit bounds abuse.

## Featuring games

The **Feature** toggle in the Games tab spotlights a creator's game. Featuring sets
`games.featured`, and `listPublicGames` orders featured games first (then newest), so a
featured public game leads the public listing (`/api/games`) and shows first in the
homepage **"Fresh from creators"** rail with a "Featured" badge. Featuring a private or
unlisted game is harmless: it only surfaces once the game is public/listed.

## Moderation: bans

Suspending a user sets `user.banned = 1` (+ reason). `server/middleware/ban-guard.ts`
then blocks that account from the entire content-write surface (`/api/games`,
`/api/decks`, `/api/playlists`, `/api/uploads` writes) with a 403 that surfaces the
reason. The same check covers the MCP write tools (`/mcp`) and better-auth's
`/update-user`. A ban also ends every session and Connect-with-Claude token at once
(`endAllAccess`), so nothing already signed in keeps working.

## Moderation: takedowns stick

Hiding a game or deck from the console also sets its `visibility_cap`. The owner can still
edit it, but no write (editor, API PATCH/PUT, MCP `set_game_meta`) can make it more visible
than the cap (`server/utils/moderation.ts`); the editor greys out the blocked choices and
says a moderator limited it. Setting it back to public from the console clears the cap;
any other console change becomes the new cap. Anonymous
hosting/playing need no account, so they are out of scope by design; moderation targets
saved content and accounts.

## Moderation: player names

Player names are public (projected on the big screen + every roster), so strong
profanity/slurs in them are masked at display time. The engine takes an optional
`nameFilter` (injected by the app as `playerNameFilter` = `maskText(name, 'moderate')`,
the same obscenity-based filter the free-text galleries use) and applies it in
`recentPlayers()` - the single point that feeds `room.players`, scoring/derive
(`ctx.players`), results, and standings - so every screen masks consistently. The RAW
name is kept for identity (`pid = hash(room+name)`), so masking is display-only and
reconnect-by-name is unaffected.

Trade-offs (inherent, documented): masking is best-effort over a trustless relay - a
relay inspector can still read the raw name in the published profile; only the rendered
surfaces are masked (that is where the harm is). And the obscenity matcher has rare
false positives, so a legitimate name that contains a flagged word (e.g. "Dick") is
masked too; that is the accepted cost of never projecting a slur.

## Moderation: reports

Any player can report a game from the **results screen** (a "Report this game" button,
no account needed). They pick a reason (hateful/offensive, sexual/explicit, harassment,
spam, or other) and may add a note; it posts to `POST /api/reports` (anonymous, but
rate-limited via its own `rep:` bucket in `server/middleware/rate-limit.ts` and
size-capped by the `reportInputSchema` Zod boundary, so it can't flood the queue). The
report stores only breadcrumbs - the reason/note, the live room code, and the game's
title + type - never any room state (the room is already over).

Admins triage in the **Reports** tab: each report can be marked **reviewed** (actioned)
or **dismissed** (no action), or reopened. Reports are intentionally thin: by the time
one is filed there is no live room left to inspect, so the workflow is to take the game
title to the **Games** tab, find the saved/published game, and take it down (set it to
private) or delete it if warranted. A report about a player's behaviour (not saved
content) is a signal only - there is no durable player account to act on (identity is
ephemeral, reconnect-by-name), so the host's in-room **kick** is the live remedy.

The `reports` table is additive and durable (a moderation queue, explicitly NOT room
state - PRD §1 allows durable moderation/stat records). It is the only place a (now
over) room's code + game title is retained, and only as a moderator breadcrumb.
