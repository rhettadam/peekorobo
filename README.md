![Peekorobo](assets/advbanner.png)

# Peekorobo

Data-driven scouting and analysis for the [FIRST Robotics Competition](https://www.firstinspires.org/robotics/frc). Peekorobo aggregates The Blue Alliance data, computes **ACE** (Adjusted Contribution Estimate) ratings, and serves teams, events, matches, maps, insights, and more.

**Live:** [peekorobo.com](https://www.peekorobo.com/) · **API:** [API docs](https://peekorobo-db-bec52087b7e6.herokuapp.com/docs)

---

## Table of contents

1. [Features](#features)
2. [ACE algorithm](#ace-algorithm)
3. [Architecture & stack](#architecture--stack)
4. [License](#license)

---

## Features

### Home

<!-- Screenshot: Home -->
![Home](docs/screenshots/home.png)

### Teams leaderboard

Browse every team for a season with:

- **Leaderboard** — sortable/paginated table (ACE, RAW, phase scores, record, ranks); export CSV/JSON; shareable URL filters (`year`, `country`, `state`, `district`)
- **Avatars** — grid of team avatars
- **Bubble chart** — configurable X/Y/color metrics, quantile bands, median lines, tooltips
- Fast first paint (top ~100), then full-season load on filter/pagination

<!-- Screenshot: Teams leaderboard -->
![Teams leaderboard](docs/screenshots/teams.png)

<!-- Screenshot: Teams bubble chart -->
![Teams bubble chart](docs/screenshots/teams-bubble.png)

### Team profile

Per-season team page (`/team/:number/:year`) with:

- Header gradient from team colors, avatar, notables (e.g. Hall of Fame / championship impact)
- Rank cards (global / country / state / district) linking to filtered leaderboards
- Links to TBA, Statbotics, and official FRC
- Season selector and career **History** page
- Tabs: **Overview** (ACE/RAW pills, recent events, performance chart), **Events**, **Awards** (blue banners first, then other awards)

<!-- Screenshot: Team profile -->
![Team profile](docs/screenshots/team.png)

### Team history

Career view (`/team/:number/history`): summary stats, blue banners wall, global rank-by-season chart (ACE in hover — rank is comparable across years; ACE units are not).

<!-- Screenshot: Team history -->
![Team history](docs/screenshots/team-history.png)

### Events browser

Season event list with week / type / district filters, shareable URLs, game-logo header, and an **Event Metrics** tab with season-wide event statistics.

<!-- Screenshot: Events -->
![Events](docs/screenshots/events.png)

### Event detail

Event page (`/event/:key`) tabs:

| Tab | Contents |
|-----|----------|
| **Teams** | Event roster; Event vs Season metrics toggle (season fallback when event metrics missing) |
| **Metrics** | Per-team ACE/RAW/auto/teleop/endgame; toggle event vs season metrics |
| **Matches** | Qual + playoff tables (paginated), colored W-L-T |
| **SoS** | Strength of schedule (client-side from matches + event ACE) |
| **Rankings** | Qual rankings (W/L/T/DQ, ACE, event ACE rank) + playoff bracket |
| **Awards** | Grouped award cards |

<!-- Screenshot: Event detail -->
![Event detail](docs/screenshots/event.png)

### Match detail

Alliance breakdown, scores, win probabilities (when available), navigation to adjacent matches, team number links (not names in tables).

<!-- Screenshot: Match -->
![Match](docs/screenshots/match.png)

### Map

Full-bleed interactive map (MapLibre GL):

- Team avatar markers + event markers (by type)
- Optional heatmap and district boundaries
- 2D / 3D globe toggle
- Search to fly to a team or event
- Collapsible layer controls

<!-- Screenshot: Map -->
![Map](docs/screenshots/map.png)

### Compare

Side-by-side team comparison for a chosen year (metrics, records, ranks).

<!-- Screenshot: Compare -->
![Compare](docs/screenshots/compare.png)

### Insights

Season cards landing page, then per-year insights: game info, manuals/reveal links when available, leaderboards and season summaries.

<!-- Screenshot: Insights -->
![Insights](docs/screenshots/insights.png)

### Accounts & social

Register / login (JWT), profile page with avatar gallery, favorites, follows, API key management, and public user profiles.

<!-- Screenshot: Profile -->
![User profile](docs/screenshots/profile.png)

---

## ACE algorithm

**ACE** is Peekorobo's contribution rating. A team's ACE is the sum of three phase ratings:

$$
\mathrm{ACE} = \mathrm{auto} + \mathrm{teleop} + \mathrm{endgame}
$$

There is no raw rating and no confidence multiplier.

### Phase scores

Each alliance score is split into auto, teleop, and endgame from TBA `score_breakdown`. Fouls and adjustments are removed first. Teleop is whatever remains after auto and the year's endgame points, so the three phases add back to the no-foul score.

Auto and endgame also track the points a robot earned on its own: auto leave or mobility, and the climb, park, or tower. Everything else stays shared across the alliance.

### Season walk

Matches are walked in season order. Before each match the model stores every robot's auto, teleop, and endgame. After a played match those ratings move toward the observed phase scores. The learning rate is higher early in a team's season and lower later. Playoff matches count for less than qualification matches.

A team with no matches yet is seeded from up to three prior seasons, normalized by that season's scoring. The first season a team appears, it starts below the field average.

Predicted alliance score is the sum of the six robots' ACE. Win probability comes from the same walk: the ACE gap, scaled by how uncertain the six ratings are and by a small win-skill term learned from results. The season rating is the rating after the team's last played match. Event ratings are the same numbers at the end of each event. Ranks use season ACE.

**Ranking points (2016+):** each team has a share of every bonus RP's probability. An alliance's chance of earning an RP is the season's base rate plus its three teams' deviations from it. After each qualification match, every team on the alliance moves part of the way toward the result (more for a team's first matches). A team starts from its pre-match ACE relative to the field. Expected RP for a match is the win RP times the win probability plus the bonus RP probabilities.

---

## Architecture & stack

```
The Blue Alliance (ETag-gated probes)
      |
      v
GitHub Actions: python -m pipeline  ---->  Postgres (Heroku)
      |                                        |
      | static JSON + assets (export job)      |
      v                                        v
Cloudflare Pages <------ React SPA ------ FastAPI (Heroku)
   (SPA + /data + /assets)                 (JSON API)
```

| Layer | Tech | Host |
|-------|------|------|
| Frontend | Vite, React, TypeScript, Mantine, TanStack Query, MapLibre | Cloudflare Pages |
| API | FastAPI, SQLAlchemy, JWT auth | Heroku |
| Database | Postgres 17 | Heroku Postgres |
| Pipeline | Python package `pipeline/` | GitHub Actions |

**Caching:** Public API GETs send `Cache-Control` (~5 min fresh, ~10 min SWR). Auth/favorites are `no-store`. Search indexes and leaderboard snapshots are static files on Pages, regenerated by the export job. The SPA also caches with TanStack Query.

### Data pipeline

The database is the source of truth; TBA is only asked what changed. Every request sends the stored ETag, so an unchanged resource costs a `304`. How often each event is probed depends on where it is in its life cycle:

| Event phase | Probed |
|-------------|--------|
| Live (start − 1 day … end + 1 day) | matches every 1 min, rankings 2 min, alliances 5 min, awards 10 min, roster 30 min |
| Within a week | roster + schedule every 3 h |
| Within 45 days / later | roster every 12 h / 24 h |
| Finished ≤ 14 days ago | late corrections every 3–24 h |
| Older | never (use `backfill`) |

Only seasons whose matches or rosters changed are recomputed. A changed season is walked in full, because each match updates the ratings the next match uses. Results are diffed against what is stored and only changed rows are written. If last season's final ratings change, the next season is re-seeded automatically. TBA errors or empty payloads never delete stored data.

| Package | Responsibility |
|---------|----------------|
| `pipeline/tba` | API client: ETags, key rotation, retries |
| `pipeline/ingest` | One module per TBA resource (events, teams, matches, rankings, alliances, awards, districts) |
| `pipeline/model/rating.py` | Auto / teleop / endgame season walk. ACE is the sum of the three |
| `pipeline/model/rp.py` | Bonus ranking-point probabilities: per-team share of each RP, updated match by match, seeded from ACE |
| `pipeline/compute` | Load a season from the database, run the model, ranks, predictions, diff-write |
| `pipeline/scheduler` | What is due (`plan.py`), tick / loop / backfill (`runner.py`) |
| `pipeline/db` | Connection, bulk upserts, SQL migrations |

**Schema (kept small for the 1 GB plan):** each fact is stored once. `event_teams` is only the roster (`event_key`, `team_number`); names and locations live in `teams`. `event_matches` keeps TBA's score breakdown as JSON plus the pipeline's prediction: `red_win_prob` (blue is `1 − red`) and `pre_match`, a `REAL[]` with three values per team slot in `red_teams`-then-`blue_teams` order (auto, teleop, endgame). The API derives ACE (the sum of the three) and predicted scores (sum of an alliance's ACE) from it. `team_epas` stores `ace`, `auto`, `teleop`, and `endgame`. A team's matches are found through `event_teams` (indexed on `team_number`), so `event_matches` needs no team index. `dq_teams` and `surrogate_teams` list disqualified and surrogate teams per match (NULL when none). `rp_pred` holds, for qualification matches from 2016 on, the probability of each bonus ranking point (red's, then blue's). Alliances are a JSON column on `events`. `tba_etags` holds each TBA path's ETag (`etag`, `fetched_at` when it last changed) and when it was last probed (`checked_at`), which is all the scheduler needs.

```
python -m pipeline migrate                  # apply pipeline/db/migrations/*.sql
python -m pipeline tick                     # one pass: probe what is due, ingest, recompute
python -m pipeline run --max-minutes 330    # keep ticking while any event is live (cron entry point)
python -m pipeline backfill 2019-2026 [--resources matches,rankings,districts] [--no-etag]
python -m pipeline recompute 2026 [--no-cascade]
python -m pipeline status                   # database size, recent TBA checks and changes, live events
python -m pipeline compact [TABLES...]      # VACUUM FULL table by table to return dead space
```

`.github/workflows/pipeline.yml` starts `run` every 5 minutes during the build season and championships (every 15 minutes in the offseason). With nothing live it exits in seconds. A Postgres advisory lock plus a concurrency group guarantee a single writer. A separate export job regenerates the leaderboard JSON and deploys the SPA.

**Local development:** writes to a non-local database are refused unless `ACE_ALLOW_PROD_WRITE=1` (only set in Actions). Restore a copy of production into a local Postgres and pass `--local`:

```
# .env
DATABASE_URL=postgres://...          # production (read-only locally)
LOCAL_DATABASE_URL=postgresql://postgres@localhost:5432/peekorobo_dev
TBA_API_KEYS=key1,key2

pg_dump -Fc --no-owner --no-privileges --exclude-table-data=users --exclude-table-data=saved_items "$DATABASE_URL" > prod.dump
pg_restore --no-owner --no-privileges -d peekorobo_dev prod.dump
python -m pipeline --local migrate && python -m pipeline --local tick
python -m pytest pipeline/tests
```

**Read model:** SPA uses public, rate-limited read endpoints. Developers can still use API keys for a dedicated rate-limit bucket (`/docs`, `/authorize`).

---

## Acknowledgments

Match and event data from [The Blue Alliance](https://www.thebluealliance.com/). FIRST and FRC are trademarks of FIRST.

Special thanks to **Patrick A. Phillips** ([@RNGKing](https://github.com/RNGKing)) for helping build the API backend and for his ongoing guidance on the architecture of the site. His contributions have been a huge help in shaping Peekorobo.

## License

See [LICENSE](LICENSE).
