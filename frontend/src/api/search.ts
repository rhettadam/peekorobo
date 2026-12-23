// Loads the search index from the API once and caches it in memory for
// client-side prefix/substring matching in the navbar and avatar picker.

import { apiGet } from "./client";
import type { SearchIndexResponse, TeamPerfResponse } from "../types/api";

const SEARCH_BASE = (import.meta.env.VITE_SEARCH_BASE_URL ?? "/data").replace(/\/$/, "");

export type SearchIndex = SearchIndexResponse;

let cache: SearchIndex | null = null;
let inflight: Promise<SearchIndex> | null = null;

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`${SEARCH_BASE}${path}`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Failed to load ${path} (${res.status})`);
  return (await res.json()) as T;
}

export async function loadSearchIndex(): Promise<SearchIndex> {
  if (cache) return cache;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      cache = await apiGet<SearchIndexResponse>("/search/index");
    } catch {
      cache = { teams: {}, events: {} };
    }
    return cache;
  })();
  return inflight;
}

// A row in a static per-year leaderboard snapshot (data/leaderboards/<year>.json).
interface StaticLeaderboardRow {
  team_number: number;
  ace: number | null;
  auto: number | null;
  teleop: number | null;
  endgame: number | null;
  wins: number | null;
  losses: number | null;
  ties: number | null;
  rank_global: number | null;
  rank_country: number | null;
  rank_state: number | null;
  rank_district: number | null;
  count_global: number | null;
  count_country: number | null;
  count_state: number | null;
  count_district: number | null;
}

interface StaticLeaderboard {
  year: number;
  generated_at: string;
  teams: StaticLeaderboardRow[];
}

/**
 * Try to load a static per-year leaderboard snapshot from the CDN. Returns the
 * rows shaped like the API's TeamPerfResponse[] so callers can use it directly,
 * or null when the snapshot is not available (caller should fall back to the API).
 */
export async function loadStaticLeaderboard(year: number): Promise<TeamPerfResponse[] | null> {
  try {
    const res = await fetch(`${SEARCH_BASE}/leaderboards/${year}.json`, {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    // Pages SPA fallback returns 200 HTML when the snapshot is missing; don't treat that as data.
    const ctype = res.headers.get("content-type") || "";
    if (!ctype.includes("application/json")) return null;
    const data = (await res.json()) as StaticLeaderboard;
    if (!data || !Array.isArray(data.teams)) return null;
    return data.teams.map((r) => ({
      team_number: r.team_number,
      team_perfs: [
        {
          year: data.year,
          ace: r.ace,
          auto: r.auto,
          teleop: r.teleop,
          endgame: r.endgame,
          wins: r.wins,
          losses: r.losses,
          ties: r.ties,
          rank_global: r.rank_global,
          rank_country: r.rank_country,
          rank_state: r.rank_state,
          rank_district: r.rank_district,
          count_global: r.count_global,
          count_country: r.count_country,
          count_state: r.count_state,
          count_district: r.count_district,
        },
      ],
    }));
  } catch {
    return null;
  }
}

// ---- Leaderboard filter options (data/countries.json, states.json, district_definitions.json) ----
export interface FilterOption {
  label: string;
  value: string;
  aliases?: string[];
}

export interface FilterOptions {
  countries: FilterOption[];
  statesByCountry: Record<string, FilterOption[]>;
  districts: FilterOption[];
}

const filterCache = new Map<number, FilterOptions>();
const filterInflight = new Map<number, Promise<FilterOptions>>();

export async function loadFilterOptions(year: number): Promise<FilterOptions> {
  const cached = filterCache.get(year);
  if (cached) return cached;
  const pending = filterInflight.get(year);
  if (pending) return pending;
  const inflight = (async () => {
    const [countries, states, seasonDistricts] = await Promise.all([
      fetchJson<FilterOption[]>("/countries.json").catch(() => [] as FilterOption[]),
      fetchJson<Record<string, FilterOption[]>>("/states.json").catch(
        () => ({}) as Record<string, FilterOption[]>,
      ),
      apiGet<{ districts: { abbreviation: string; display_name: string; aliases?: string[] }[] }>(
        `/districts/${year}`,
      ).catch(() => ({ districts: [] })),
    ]);
    const districts: FilterOption[] = [
      { label: "All Districts", value: "All" },
      ...seasonDistricts.districts
        .map((district) => ({
          label: district.display_name || district.abbreviation,
          value: district.abbreviation,
          aliases: district.aliases ?? [district.abbreviation],
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    ];
    const options = { countries, statesByCountry: states, districts };
    filterCache.set(year, options);
    return options;
  })();
  filterInflight.set(year, inflight);
  try {
    return await inflight;
  } finally {
    filterInflight.delete(year);
  }
}

export interface TeamSuggestion {
  type: "team";
  teamNumber: number;
  nickname: string;
  lastYear: number | null;
}

export interface EventSuggestion {
  type: "event";
  eventKey: string;
  name: string;
}

export type Suggestion = TeamSuggestion | EventSuggestion;

function yearFromEventKey(key: string): number {
  return /^\d{4}/.test(key) ? Number(key.slice(0, 4)) : 0;
}

function wordStartsWith(text: string, query: string): boolean {
  return text.split(/[^a-z0-9]+/).some((word) => word.startsWith(query));
}

/** Fast client-side prefix/substring search over the loaded index. */
export function searchIndex(
  index: SearchIndex,
  rawQuery: string,
  limit = 12,
  preferYear?: number,
): Suggestion[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];

  const teamResults: Array<{ score: number; s: TeamSuggestion }> = [];
  for (const [numStr, info] of Object.entries(index.teams)) {
    const nickname = info.nickname || "";
    const nickLower = nickname.toLowerCase();
    let score = -1;
    if (numStr === query) score = 0;
    else if (numStr.startsWith(query)) score = 1;
    else if (nickLower.startsWith(query) || wordStartsWith(nickLower, query)) score = 2;
    else if (nickLower.includes(query)) score = 3;
    else if (numStr.includes(query)) score = 4;
    if (score >= 0) {
      teamResults.push({
        score,
        s: {
          type: "team",
          teamNumber: Number(numStr),
          nickname,
          lastYear: info.last_year ?? null,
        },
      });
    }
  }

  // Token-based event matching so queries like "2025 bayou regional" or
  // "bayou regional 2024" resolve: every term must appear somewhere in
  // "<year> <name> <key>". The year prefix of the event key is searchable.
  const terms = query.split(/\s+/).filter(Boolean);
  const eventResults: Array<{ score: number; s: EventSuggestion }> = [];
  for (const [key, name] of Object.entries(index.events)) {
    const keyLower = key.toLowerCase();
    const nameLower = (name || "").toLowerCase();
    const year = /^\d{4}/.test(key) ? key.slice(0, 4) : "";
    const haystack = `${year} ${nameLower} ${keyLower}`;
    if (!terms.every((t) => haystack.includes(t))) continue;
    let score = 4;
    if (keyLower === query) score = 0;
    else if (keyLower.startsWith(query)) score = 1;
    else if (nameLower.startsWith(query) || wordStartsWith(nameLower, query)) score = 2;
    else if (nameLower.includes(query)) score = 3;
    const label = year ? `${year} ${name || key}` : name || key;
    eventResults.push({ score, s: { type: "event", eventKey: key, name: label } });
  }

  teamResults.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    if (preferYear) {
      const aYear = a.s.lastYear === preferYear ? 0 : 1;
      const bYear = b.s.lastYear === preferYear ? 0 : 1;
      if (aYear !== bYear) return aYear - bYear;
    }
    return a.s.teamNumber - b.s.teamNumber;
  });
  // Same relevance first, then the selected season, then the newest event.
  eventResults.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    if (preferYear) {
      const aYear = yearFromEventKey(a.s.eventKey) === preferYear ? 0 : 1;
      const bYear = yearFromEventKey(b.s.eventKey) === preferYear ? 0 : 1;
      if (aYear !== bYear) return aYear - bYear;
    }
    return b.s.eventKey.localeCompare(a.s.eventKey);
  });

  const half = Math.ceil(limit / 2);
  const teams = teamResults.slice(0, half).map((r) => r.s);
  const events = eventResults.slice(0, limit - teams.length).map((r) => r.s);
  return [...teams, ...events];
}
