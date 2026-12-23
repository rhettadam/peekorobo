import { Anchor, Box, Group, Stack, Text } from "@mantine/core";
import { Link } from "react-router-dom";
import { aceColor, contrastText, type PercentileThresholds } from "../lib/epa";
import type { PreMatchTeamDisplays } from "../lib/predictionSource";
import { TeamAvatar } from "./TeamAvatar";
import { TeamName } from "./TeamName";

const PARTS = [
  { key: "auto", label: "Auto", color: "#e03131" },
  { key: "teleop", label: "Teleop", color: "#1c7ed6" },
  { key: "endgame", label: "End", color: "#2f9e44" },
] as const;

export function MatchRobots({
  year,
  redTeams,
  blueTeams,
  ratings,
  thresholds,
}: {
  year: number;
  redTeams: number[];
  blueTeams: number[];
  ratings: PreMatchTeamDisplays | null;
  thresholds: PercentileThresholds;
}) {
  if (!ratings) return null;
  const scale = Math.max(
    1,
    ...[...redTeams, ...blueTeams].map((team) => Math.max(ratings[String(team)]?.ace ?? 0, 0)),
  );

  return (
    <Box
      style={{
        border: "1px solid var(--mantine-color-default-border)",
        borderRadius: 20,
        background: "var(--mantine-color-default)",
        padding: "14px 16px 8px",
      }}
    >
      <Group justify="space-between" mb="sm">
        <Text size="xs" fw={800} tt="uppercase" c="dimmed">Robots</Text>
        <Group gap="md">
          {PARTS.map((part) => (
            <Group key={part.key} gap={6}>
              <Box w={8} h={8} style={{ borderRadius: 99, background: part.color }} />
              <Text size="xs" c="dimmed" tt="uppercase" fw={700}>{part.label}</Text>
            </Group>
          ))}
        </Group>
      </Group>
      <AllianceRobots color="red" teams={redTeams} year={year} ratings={ratings} thresholds={thresholds} scale={scale} />
      <AllianceRobots color="blue" teams={blueTeams} year={year} ratings={ratings} thresholds={thresholds} scale={scale} />
    </Box>
  );
}

function AllianceRobots({
  color,
  teams,
  year,
  ratings,
  thresholds,
  scale,
}: {
  color: "red" | "blue";
  teams: number[];
  year: number;
  ratings: PreMatchTeamDisplays;
  thresholds: PercentileThresholds;
  scale: number;
}) {
  return (
    <Stack gap={8} mb="sm">
      <Text size="xs" fw={800} tt="uppercase" c={color}>{color}</Text>
      {teams.map((team) => {
        const rating = ratings[String(team)];
        const ace = rating?.ace;
        const pill = aceColor(ace, thresholds);
        return (
          <Group key={team} gap="sm" wrap="nowrap" align="center">
            <Anchor component={Link} to={`/team/${team}/${year}`} aria-label={`Team ${team}`}>
              <TeamAvatar teamNumber={team} size={28} radius={6} bordered />
            </Anchor>
            <Box w={52}>
              <TeamName teamNumber={team} year={year} numberOnly fw={700} />
            </Box>
            <Text
              size="xs"
              fw={800}
              px={6}
              py={2}
              style={{
                borderRadius: 6,
                background: pill ?? "var(--mantine-color-default-hover)",
                color: pill ? contrastText(pill) : undefined,
                minWidth: 40,
                textAlign: "center",
              }}
            >
              {ace == null ? "—" : ace.toFixed(1)}
            </Text>
            <Box style={{ flex: 1, display: "flex", height: 8, borderRadius: 99, overflow: "hidden", background: "var(--mantine-color-default-hover)" }}>
              {PARTS.map((part) => {
                const value = Math.max(rating?.[part.key] ?? 0, 0);
                if (!value) return null;
                return <Box key={part.key} style={{ width: `${(value / scale) * 100}%`, background: part.color }} />;
              })}
            </Box>
            <Text size="xs" c="dimmed" style={{ whiteSpace: "nowrap" }}>
              {fmt(rating?.auto)} · {fmt(rating?.teleop)} · {fmt(rating?.endgame)}
            </Text>
          </Group>
        );
      })}
    </Stack>
  );
}

function fmt(value: number | null | undefined) {
  if (value == null) return "—";
  return value.toFixed(1);
}
