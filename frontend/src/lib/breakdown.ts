/** Readable views of a TBA score breakdown, plus the phase split the model uses. */

const ENDGAME_KEYS: Record<number, string[]> = {
  2017: ["teleopTakeoffPoints"],
  2018: ["endgamePoints"],
  2019: ["habClimbPoints"],
  2020: ["endgamePoints"],
  2022: ["endgamePoints"],
  2023: ["endGameChargeStationPoints", "endGameParkPoints"],
  2024: ["endGameTotalStagePoints"],
  2025: ["endGameBargePoints"],
  2026: ["endGameTowerPoints"],
};

export interface PhasePoints {
  auto: number;
  teleop: number;
  endgame: number;
  fouls: number;
}

export interface BreakdownField {
  label: string;
  value: string;
}

export interface RobotLine {
  slot: number;
  auto: string;
  endgame: string;
}

function sideOf(breakdown: Record<string, unknown> | null | undefined, color: "red" | "blue") {
  const side = breakdown?.[color];
  return side && typeof side === "object" ? (side as Record<string, unknown>) : null;
}

function num(side: Record<string, unknown>, ...keys: string[]): number | null {
  for (const key of keys) {
    const value = side[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
}

function text(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : value.toFixed(1);
  return String(value);
}

export function foulPoints(side: Record<string, unknown> | null): number {
  if (!side) return 0;
  return (num(side, "foulPoints", "foul_points") ?? 0) + (num(side, "adjustPoints", "adjust_points") ?? 0);
}

export function phasePoints(
  year: number,
  breakdown: Record<string, unknown> | null | undefined,
  color: "red" | "blue",
  score: number,
): PhasePoints | null {
  const side = sideOf(breakdown, color);
  if (!side) return null;
  const auto = num(side, "autoPoints", "totalAutoPoints", "auto_points");
  if (auto == null) return null;
  const endKeys = ENDGAME_KEYS[year] ?? [];
  let endgame = 0;
  if (endKeys.length) {
    const parts = endKeys.map((key) => num(side, key));
    if (parts.some((v) => v == null)) return null;
    endgame = parts.reduce<number>((sum, v) => sum + (v ?? 0), 0);
  }
  const fouls = foulPoints(side);
  const teleop = Math.max(score - fouls, 0) - auto - endgame;
  return { auto, teleop: Math.max(teleop, 0), endgame, fouls };
}

const SKIP_KEYS = new Set([
  "rp",
  "totalPoints",
  "foulPoints",
  "adjustPoints",
  "autoPoints",
  "totalAutoPoints",
  "teleopPoints",
  "totalTeleopPoints",
  "endgamePoints",
]);

function humanize(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/Robot(\d)/g, " robot $1")
    .replace(/shift(\d)/gi, "Shift $1")
    .replace(/([A-Za-z])(\d)/g, "$1 $2")
    .replace(/(\d)([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());
}

export function robotLines(
  breakdown: Record<string, unknown> | null | undefined,
  color: "red" | "blue",
): RobotLine[] {
  const side = sideOf(breakdown, color);
  if (!side) return [];
  const lines: RobotLine[] = [];
  for (let slot = 1; slot <= 3; slot++) {
    const auto =
      side[`autoTowerRobot${slot}`] ??
      side[`autoLineRobot${slot}`] ??
      side[`taxiRobot${slot}`] ??
      side[`mobilityRobot${slot}`] ??
      side[`robot${slot}Auto`] ??
      side[`initLineRobot${slot}`] ??
      side[`habLineRobot${slot}`];
    const endgame =
      side[`endGameTowerRobot${slot}`] ??
      side[`endGameRobot${slot}`] ??
      side[`endgameRobot${slot}`] ??
      side[`endGameChargeStationRobot${slot}`];
    if (auto == null && endgame == null) continue;
    lines.push({ slot, auto: text(auto), endgame: text(endgame) });
  }
  return lines;
}

export interface BreakdownRow {
  section: string;
  label: string;
  red: string;
  blue: string;
  emphasize?: boolean;
}

function sectionFor(key: string): string {
  if (/auto|taxi/i.test(key)) return "Autonomous";
  if (/endGame|endgame|hab|climb|barge|tower|chargeStation/i.test(key)) return "Endgame";
  if (/foul|adjust|penalty|tech/i.test(key)) return "Fouls";
  if (/Achieved|RankingPoint|bonus/i.test(key)) return "Ranking points";
  if (/teleop|shift|hub|cargo|coral|note|transition/i.test(key)) return "Teleoperated";
  return "Match";
}

function cellText(value: unknown, robot = false): string {
  if (value == null || value === "") return robot ? "✗" : "—";
  if (typeof value === "boolean") return value ? "✓" : "✗";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : value.toFixed(1);
  if (value === "None" || value === "No") return "✗";
  if (value === "Yes") return "✓";
  return String(value);
}

function skipCount(key: string, source: Record<string, unknown>): boolean {
  if (!/Count$/i.test(key) && key !== "foulCount" && key !== "techFoulCount") return false;
  const pointsKey = key.replace(/Count$/i, "Points");
  return pointsKey !== key && pointsKey in source;
}

function flattenSide(
  side: Record<string, unknown> | null,
  teams: number[],
): Map<string, { section: string; label: string; value: string }> {
  const out = new Map<string, { section: string; label: string; value: string }>();
  if (!side) return out;
  const add = (key: string, label: string, value: unknown, section = sectionFor(key)) => {
    out.set(key, { section, label, value: cellText(value) });
  };

  for (const [key, value] of Object.entries(side)) {
    if (key === "rp" || key === "totalPoints" || key === "uncounted") continue;
    if (skipCount(key, side)) continue;
    const robot = key.match(/^(.*?)(?:Robot)?(\d)$/);
    if (robot && teams[Number(robot[2]) - 1] != null && (typeof value === "string" || typeof value === "boolean")) {
      const prefix = robot[1] || "robot";
      const groupKey = `robot:${prefix}`;
      const parts = teams.map((team, index) => {
        const slotValue = side[`${prefix}Robot${index + 1}`] ?? side[`${prefix}${index + 1}`];
        return `${team} ${cellText(slotValue, true)}`;
      });
      out.set(groupKey, {
        section: sectionFor(prefix),
        label: humanize(prefix),
        value: parts.join("   "),
      });
      continue;
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const nested = value as Record<string, unknown>;
      for (const [inner, innerValue] of Object.entries(nested)) {
        if (innerValue && typeof innerValue === "object") continue;
        if (inner === "uncounted" || skipCount(inner, nested)) continue;
        add(`${key}.${inner}`, humanize(inner), innerValue, sectionFor(`${key} ${inner}`));
      }
      continue;
    }
    add(key, humanize(key), value);
  }
  return out;
}

const SECTION_ORDER = ["Autonomous", "Teleoperated", "Endgame", "Ranking points", "Fouls", "Match"];

/** Side-by-side score breakdown rows, Match13 style: red value, label, blue value. */
export function pairedBreakdown(
  breakdown: Record<string, unknown> | null | undefined,
  redTeams: number[],
  blueTeams: number[],
): BreakdownRow[] {
  const red = flattenSide(sideOf(breakdown, "red"), redTeams);
  const blue = flattenSide(sideOf(breakdown, "blue"), blueTeams);
  const keys = [...new Set([...red.keys(), ...blue.keys()])];
  const rows = keys.map((key) => {
    const left = red.get(key);
    const right = blue.get(key);
    return {
      section: left?.section ?? right?.section ?? "Match",
      label: left?.label ?? right?.label ?? humanize(key),
      red: left?.value ?? "—",
      blue: right?.value ?? "—",
      emphasize: /^(totalAutoPoints|totalTeleopPoints|autoPoints|teleopPoints)$/i.test(key),
    };
  });
  rows.sort((a, b) => {
    const section = SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section);
    if (section !== 0) return section;
    return a.label.localeCompare(b.label);
  });
  return rows;
}

/** Scalar breakdown fields that are useful beyond the phase totals. */
export function detailFields(
  breakdown: Record<string, unknown> | null | undefined,
  color: "red" | "blue",
): BreakdownField[] {
  const side = sideOf(breakdown, color);
  if (!side) return [];
  const fields: BreakdownField[] = [];
  const push = (label: string, value: unknown) => {
    if (value == null || value === "" || value === "None") return;
    fields.push({ label, value: text(value) });
  };

  push("Minor fouls", side.minorFoulCount || null);
  push("Major fouls", side.majorFoulCount || null);

  for (const [key, value] of Object.entries(side)) {
    if (SKIP_KEYS.has(key)) continue;
    if (/Robot\d$/.test(key) || /^robot\d/.test(key)) continue;
    if (/foul/i.test(key) || key === "penalties" || key === "adjustPoints") continue;
    if (typeof value === "object" && value !== null) continue;
    if (value === 0 || value === false || value === "None") continue;
    fields.push({ label: humanize(key), value: text(value) });
  }
  return fields;
}
