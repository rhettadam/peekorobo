import type { MatchResponse } from "../types/api";
import { isPlayed } from "./prediction";

export const RP_NAMES: Record<number, string[]> = {
  2016: ["Breach", "Capture"],
  2017: ["Rotor", "kPa"],
  2018: ["Auto Quest", "Face the Boss"],
  2019: ["Complete Rocket", "HAB Docking"],
  2020: ["Shield Energized", "Shield Operational"],
  2021: ["Shield Energized", "Shield Operational"],
  2022: ["Cargo Bonus", "Hangar Bonus"],
  2023: ["Sustainability", "Activation"],
  2024: ["Melody", "Ensemble"],
  2025: ["Auto", "Coral", "Barge"],
  2026: ["Energized", "Supercharged", "Traversal"],
};

export function rpNames(year: number | null | undefined, fallback?: string[]): string[] {
  if (fallback && fallback.length) return fallback;
  if (year && RP_NAMES[year]) return RP_NAMES[year];
  return [];
}

export function winRp(year: number): number {
  return year >= 2025 ? 3 : 2;
}

export function allianceTeams(match: MatchResponse, color: "red" | "blue"): number[] {
  return color === "red" ? match.red_teams : match.blue_teams;
}

export function teamAlliance(match: MatchResponse, team: number): "red" | "blue" | null {
  if (match.red_teams.includes(team)) return "red";
  if (match.blue_teams.includes(team)) return "blue";
  return null;
}

/** Surrogates and disqualified robots do not earn ranking points. */
export function earnsRp(match: MatchResponse, team: number): boolean {
  return !(match.surrogate_teams ?? []).includes(team) && !(match.dq_teams ?? []).includes(team);
}

export function allianceBonusRp(match: MatchResponse, color: "red" | "blue"): boolean[] | null {
  const flags = color === "red" ? match.red_bonus_rp : match.blue_bonus_rp;
  return flags && flags.length ? flags : null;
}

export function allianceRpProbs(match: MatchResponse, color: "red" | "blue"): number[] | null {
  const probs = color === "red" ? match.red_rp_probs : match.blue_rp_probs;
  return probs && probs.length ? probs : null;
}

export function allianceRpTotal(match: MatchResponse, color: "red" | "blue"): number | null {
  const total = color === "red" ? match.red_rp : match.blue_rp;
  return total == null ? null : total;
}

export function allianceExpectedRp(match: MatchResponse, color: "red" | "blue"): number | null {
  const value = color === "red" ? match.red_expected_rp : match.blue_expected_rp;
  return value == null ? null : value;
}

export interface TeamRpRow {
  teamNumber: number;
  matches: number;
  rp: number;
  rpPerMatch: number | null;
  bonusCounts: number[];
  bonusRates: Array<number | null>;
  expectedRp: number | null;
  rpError: number | null;
}

export function buildTeamRpRows(
  matches: MatchResponse[],
  teamNumbers: number[],
  bonusCount: number,
): TeamRpRow[] {
  const quals = matches.filter((m) => m.comp_level === "qm" && isPlayed(m));
  return teamNumbers
    .map((teamNumber) => {
      let played = 0;
      let rp = 0;
      let expected = 0;
      let expectedN = 0;
      const bonusCounts = Array.from({ length: bonusCount }, () => 0);
      let bonusKnown = 0;
      for (const match of quals) {
        const color = teamAlliance(match, teamNumber);
        if (!color || !earnsRp(match, teamNumber)) continue;
        const total = allianceRpTotal(match, color);
        const bonus = allianceBonusRp(match, color);
        if (total == null && !bonus) continue;
        played += 1;
        if (total != null) rp += total;
        const exp = allianceExpectedRp(match, color);
        if (exp != null) {
          expected += exp;
          expectedN += 1;
        }
        if (bonus) {
          bonusKnown += 1;
          bonus.forEach((earned, i) => {
            if (earned && i < bonusCounts.length) bonusCounts[i] += 1;
          });
        }
      }
      return {
        teamNumber,
        matches: played,
        rp,
        rpPerMatch: played ? rp / played : null,
        bonusCounts,
        bonusRates: bonusCounts.map((count) => (bonusKnown ? count / bonusKnown : null)),
        expectedRp: expectedN ? expected : null,
        rpError: expectedN && played ? rp - expected : null,
      };
    })
    .filter((row) => row.matches > 0)
    .sort((a, b) => (b.rpPerMatch ?? -1) - (a.rpPerMatch ?? -1) || b.rp - a.rp);
}
