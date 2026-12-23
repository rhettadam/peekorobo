import type { MatchResponse } from "../types/api";
import { isPlayed } from "./prediction";
import { allianceExpectedRp, earnsRp, winRp } from "./rp";

export interface SimTeamResult {
  teamNumber: number;
  meanRank: number;
  rankP10: number;
  rankP90: number;
  meanRp: number;
  playoffPct: number;
  captainPct: number;
  rankPct: number[];
}

export interface EventSimResult {
  teams: SimTeamResult[];
  rankCount: number;
  sims: number;
  fromQual: number;
  lockedQuals: number;
  sampledQuals: number;
}

export interface SimOptions {
  sims?: number;
  seed?: number;
  /** Quals at or after this match number are sampled. Earlier played quals stay locked. */
  fromQual?: number;
}

function mulberry32(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] * (hi - idx) + sorted[hi] * (idx - lo);
}

export function qualificationMatches(matches: MatchResponse[]): MatchResponse[] {
  return matches
    .filter((m) => m.comp_level === "qm")
    .sort((a, b) => a.match_number - b.match_number || a.match_key.localeCompare(b.match_key));
}

export function qualHasResult(match: MatchResponse): boolean {
  return match.red_rp != null && match.blue_rp != null;
}

export function nextOpenQual(matches: MatchResponse[]): number {
  const quals = qualificationMatches(matches);
  const open = quals.find((match) => !qualHasResult(match));
  return open?.match_number ?? quals[0]?.match_number ?? 1;
}

function lockedRp(match: MatchResponse, color: "red" | "blue", fromQual: number): number | null {
  if (match.match_number >= fromQual) return null;
  if (!qualHasResult(match) && !isPlayed(match)) return null;
  const stored = color === "red" ? match.red_rp : match.blue_rp;
  return stored ?? null;
}

/**
 * Monte Carlo qualification ranks.
 * Quals before `fromQual` keep stored ranking points when the match has a result.
 * The start qual and everything after it is sampled from win and bonus RP chances.
 */
export function simulateEvent(
  matches: MatchResponse[],
  teamNumbers: number[],
  year: number,
  options: SimOptions | number = {},
  seedArg = 254,
): EventSimResult {
  const opts: SimOptions = typeof options === "number" ? { sims: options, seed: seedArg } : options;
  const sims = opts.sims ?? 1500;
  const seed = opts.seed ?? 254;
  const quals = qualificationMatches(matches);
  const fromQual = opts.fromQual ?? nextOpenQual(matches);
  const empty: EventSimResult = {
    teams: [],
    rankCount: teamNumbers.length,
    sims,
    fromQual,
    lockedQuals: 0,
    sampledQuals: 0,
  };
  if (!quals.length || !teamNumbers.length) return empty;

  const rand = mulberry32(seed);
  const winPoints = winRp(year);
  const rankCount = teamNumbers.length;
  const ranks: Record<number, number[]> = {};
  const rps: Record<number, number[]> = {};
  const playoffs: Record<number, number> = {};
  const captains: Record<number, number> = {};
  const hist: Record<number, number[]> = {};
  for (const team of teamNumbers) {
    ranks[team] = [];
    rps[team] = [];
    playoffs[team] = 0;
    captains[team] = 0;
    hist[team] = Array.from({ length: rankCount }, () => 0);
  }

  let lockedQuals = 0;
  let sampledQuals = 0;
  for (const match of quals) {
    if (lockedRp(match, "red", fromQual) != null && lockedRp(match, "blue", fromQual) != null) lockedQuals += 1;
    else sampledQuals += 1;
  }

  for (let s = 0; s < sims; s++) {
    const points = new Map<number, number>();
    const played = new Map<number, number>();
    for (const team of teamNumbers) {
      points.set(team, 0);
      played.set(team, 0);
    }

    for (const match of quals) {
      const redRp = allianceRp(match, "red", winPoints, fromQual, rand);
      const blueRp = allianceRp(match, "blue", winPoints, fromQual, rand);
      for (const team of match.red_teams) {
        if (!points.has(team) || !earnsRp(match, team)) continue;
        points.set(team, (points.get(team) ?? 0) + redRp);
        played.set(team, (played.get(team) ?? 0) + 1);
      }
      for (const team of match.blue_teams) {
        if (!points.has(team) || !earnsRp(match, team)) continue;
        points.set(team, (points.get(team) ?? 0) + blueRp);
        played.set(team, (played.get(team) ?? 0) + 1);
      }
    }

    const order = [...teamNumbers].sort((a, b) => {
      const avgA = (played.get(a) ?? 0) ? (points.get(a) ?? 0) / (played.get(a) ?? 1) : 0;
      const avgB = (played.get(b) ?? 0) ? (points.get(b) ?? 0) / (played.get(b) ?? 1) : 0;
      if (avgB !== avgA) return avgB - avgA;
      return (points.get(b) ?? 0) - (points.get(a) ?? 0);
    });
    order.forEach((team, index) => {
      const rank = index + 1;
      ranks[team].push(rank);
      hist[team][index] += 1;
      const n = played.get(team) ?? 0;
      rps[team].push(n ? (points.get(team) ?? 0) / n : 0);
      if (rank <= 8) playoffs[team] += 1;
      if (rank === 1) captains[team] += 1;
    });
  }

  const teams = teamNumbers
    .map((teamNumber) => {
      const rankList = [...ranks[teamNumber]].sort((a, b) => a - b);
      const rpList = rps[teamNumber];
      const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
      return {
        teamNumber,
        meanRank: mean(rankList),
        rankP10: quantile(rankList, 0.1),
        rankP90: quantile(rankList, 0.9),
        meanRp: mean(rpList),
        playoffPct: (100 * playoffs[teamNumber]) / sims,
        captainPct: (100 * captains[teamNumber]) / sims,
        rankPct: hist[teamNumber].map((count) => (100 * count) / sims),
      };
    })
    .sort((a, b) => a.meanRank - b.meanRank);

  return { teams, rankCount, sims, fromQual, lockedQuals, sampledQuals };
}

function allianceRp(
  match: MatchResponse,
  color: "red" | "blue",
  winPoints: number,
  fromQual: number,
  rand: () => number,
): number {
  const locked = lockedRp(match, color, fromQual);
  if (locked != null) return locked;
  const winProb = color === "red" ? match.red_win_prob : match.blue_win_prob;
  const probs = color === "red" ? match.red_rp_probs : match.blue_rp_probs;
  let rp = 0;
  if (winProb != null) rp += rand() < winProb ? winPoints : 0;
  else if (allianceExpectedRp(match, color) != null) rp += allianceExpectedRp(match, color) ?? 0;
  if (probs) {
    for (const p of probs) if (rand() < p) rp += 1;
  }
  return rp;
}
