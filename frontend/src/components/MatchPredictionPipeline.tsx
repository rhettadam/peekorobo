import { Box, Group, Stack, Text } from "@mantine/core";
import { Link } from "react-router-dom";
import type { MatchResponse } from "../types/api";
import {
  PRE_MATCH_SOURCE_LABELS,
  sumPreMatchField,
  type PreMatchTeamDisplays,
} from "../lib/predictionSource";
import { rpNames, winRp } from "../lib/rp";
import { TeamAvatar } from "./TeamAvatar";

const PHASES = [
  { key: "auto", color: "#e03131" },
  { key: "teleop", color: "#1c7ed6" },
  { key: "endgame", color: "#2f9e44" },
] as const;

const SOURCE_COLOR: Record<string, string> = {
  in_event: "#2f9e44",
  carry_prior: "#1c7ed6",
  prior_event: "#1c7ed6",
  prior_season: "#f08c00",
  unrated: "#868e96",
};

function n(value: number | null | undefined, digits = 1) {
  if (value == null || !Number.isFinite(value)) return "—";
  const rounded = Number(value.toFixed(digits));
  return (Object.is(rounded, -0) ? 0 : rounded).toFixed(digits);
}

function expected(winPoints: number, winProb: number | null, probs?: number[] | null) {
  if (winProb == null || !probs?.length) return null;
  return winPoints * winProb + probs.reduce((sum, value) => sum + value, 0);
}

export function MatchPredictionPipeline({
  match,
  year,
  ratings,
  names,
  redPred,
  bluePred,
}: {
  match: MatchResponse;
  year: number;
  ratings: PreMatchTeamDisplays | null;
  names?: string[];
  redPred: number | null;
  bluePred: number | null;
}) {
  const rp = rpNames(year, names);
  const redAce = sumPreMatchField(ratings, match.red_teams, "ace") ?? match.red_predicted_score ?? redPred;
  const blueAce = sumPreMatchField(ratings, match.blue_teams, "ace") ?? match.blue_predicted_score ?? bluePred;
  const redScore = redPred != null ? Math.round(redPred) : redAce != null ? Math.round(redAce) : null;
  const blueScore = bluePred != null ? Math.round(bluePred) : blueAce != null ? Math.round(blueAce) : null;
  const redProb = match.red_win_prob ?? null;
  const blueProb = match.blue_win_prob ?? (redProb != null ? 1 - redProb : null);
  return (
    <Box
      style={{
        border: "1px solid var(--mantine-color-default-border)",
        borderRadius: 20,
        background: "var(--mantine-color-default)",
        padding: "14px 16px 16px",
      }}
    >
      <Group justify="space-between" align="flex-end" mb="md">
        <Box>
          <Text size="xs" fw={800} tt="uppercase" c="dimmed">Prediction</Text>
          <Text fz={32} fw={800} lh={1} c="red" mt={4}>{redScore ?? "—"}</Text>
        </Box>
        <Text size="xs" fw={800} tt="uppercase" c="dimmed" pb={6}>ACE</Text>
        <Text fz={32} fw={800} lh={1} c="blue">{blueScore ?? "—"}</Text>
      </Group>

      <Stack gap="lg">
        <AllianceBuild color="red" teams={match.red_teams} year={year} ratings={ratings} total={redAce} />
        <AllianceBuild color="blue" teams={match.blue_teams} year={year} ratings={ratings} total={blueAce} />

        {rp.length ? (
          <Group justify="space-between" align="center">
            <Text fz={22} fw={800} c="red">{n(match.red_expected_rp ?? expected(winRp(year), redProb, match.red_rp_probs), 2)}</Text>
            <Text size="xs" fw={800} tt="uppercase" c="dimmed">Expected RP</Text>
            <Text fz={22} fw={800} c="blue">{n(match.blue_expected_rp ?? expected(winRp(year), blueProb, match.blue_rp_probs), 2)}</Text>
          </Group>
        ) : null}
      </Stack>
    </Box>
  );
}

function AllianceBuild({
  color,
  teams,
  year,
  ratings,
  total,
}: {
  color: "red" | "blue";
  teams: number[];
  year: number;
  ratings: PreMatchTeamDisplays | null;
  total: number | null;
}) {
  const weights = teams.map((team) => Math.max(ratings?.[String(team)]?.ace ?? 0, 0));
  const weightSum = weights.reduce((sum, value) => sum + value, 0) || 1;
  const shades = [100, 72, 48];

  return (
    <Stack gap={8}>
      <Group justify="space-between">
        <Text size="xs" fw={800} tt="uppercase" c={color}>{color}</Text>
        <Text size="xs" fw={800} c={color}>{n(total)}</Text>
      </Group>
      <Box className="match-pred-share">
        {teams.map((team, index) => {
          const pct = (weights[index] / weightSum) * 100;
          return (
            <Box
              key={team}
              style={{
                width: `${pct}%`,
                background: `color-mix(in srgb, var(--mantine-color-${color}-6) ${shades[index]}%, black)`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {pct >= 16 ? (
                <Text size="xs" fw={800} c="white" style={{ lineHeight: 1 }}>{team}</Text>
              ) : null}
            </Box>
          );
        })}
      </Box>
      {teams.map((team, index) => {
        const rating = ratings?.[String(team)];
        const source = rating?.source ?? "unrated";
        return (
          <Group key={team} gap="sm" wrap="nowrap" align="center">
            <Box w={8} h={8} style={{ borderRadius: 99, flex: "0 0 auto", background: `color-mix(in srgb, var(--mantine-color-${color}-6) ${shades[index]}%, transparent)` }} />
            <TeamAvatar teamNumber={team} size={24} radius={6} bordered />
            <Box style={{ minWidth: 0, flex: 1 }}>
              <Group gap={8} wrap="nowrap">
                <Text component={Link} to={`/team/${team}/${year}`} size="sm" fw={800} c={color} style={{ textDecoration: "none" }}>
                  {team}
                </Text>
                <Group gap={4} wrap="nowrap">
                  <Box w={7} h={7} style={{ borderRadius: 99, background: SOURCE_COLOR[source] }} />
                  <Text size="xs" c="dimmed">{PRE_MATCH_SOURCE_LABELS[source]}</Text>
                </Group>
              </Group>
              <Box className="match-pred-phase" mt={5}>
                {PHASES.map((phase) => {
                  const value = Math.max(rating?.[phase.key] ?? 0, 0);
                  const mix = PHASES.reduce((sum, item) => sum + Math.max(rating?.[item.key] ?? 0, 0), 0);
                  if (!value || !mix) return null;
                  return <Box key={phase.key} style={{ width: `${(value / mix) * 100}%`, background: phase.color }} />;
                })}
              </Box>
            </Box>
            <Text size="sm" fw={800} w={48} ta="right" style={{ fontVariantNumeric: "tabular-nums" }}>
              {n(rating?.ace)}
            </Text>
          </Group>
        );
      })}
    </Stack>
  );
}
