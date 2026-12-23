import { Box, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import type { MatchResponse } from "../types/api";
import { pairedBreakdown, phasePoints } from "../lib/breakdown";
import { rpNames } from "../lib/rp";

const PHASES = [
  { key: "auto", label: "Auto", color: "#e03131" },
  { key: "teleop", label: "Teleop", color: "#1c7ed6" },
  { key: "endgame", label: "Endgame", color: "#2f9e44" },
  { key: "fouls", label: "Fouls", color: "#868e96" },
] as const;

function pct(value: number | undefined) {
  if (value == null) return "—";
  if (value < 0.01) return "<1%";
  return `${Math.round(value * 100)}%`;
}

export function MatchBreakdown({
  match,
  year,
}: {
  match: MatchResponse;
  year: number;
}) {
  const rows = pairedBreakdown(match.score_breakdown, match.red_teams, match.blue_teams);
  const redPhase = phasePoints(year, match.score_breakdown, "red", match.red_score);
  const bluePhase = phasePoints(year, match.score_breakdown, "blue", match.blue_score);
  const played = Boolean(match.score_breakdown) || match.red_score > 0 || match.blue_score > 0;
  if (!played) return null;

  const phaseTotal = (phase: { auto: number; teleop: number; endgame: number; fouls: number } | null) =>
    phase ? Math.max(1, phase.auto + phase.teleop + phase.endgame + phase.fouls) : 1;

  return (
    <Stack gap="md">
      <Box
        style={{
          border: "1px solid var(--mantine-color-default-border)",
          borderRadius: 20,
          overflow: "hidden",
          background: "var(--mantine-color-default)",
        }}
      >
        {redPhase && bluePhase ? (
          <Stack gap="sm" px="md" pt="md" pb="sm">
            <Group gap="md">
              {PHASES.map((phase) => (
                <Group key={phase.key} gap={6}>
                  <Box w={8} h={8} style={{ borderRadius: 99, background: phase.color }} />
                  <Text size="xs" c="dimmed" tt="uppercase" fw={700}>{phase.label}</Text>
                </Group>
              ))}
            </Group>
            <PhaseBar color="red" phase={redPhase} scale={phaseTotal(redPhase)} />
            <PhaseBar color="blue" phase={bluePhase} scale={phaseTotal(bluePhase)} />
          </Stack>
        ) : null}

        {rows.map((row, index) => {
          const showSection = index === 0 || rows[index - 1].section !== row.section;
          return (
            <Box key={`${row.section}-${row.label}`}>
              {showSection ? (
                <Text size="xs" fw={800} tt="uppercase" c="dimmed" ta="center" pt="sm" pb={4}>
                  {row.section}
                </Text>
              ) : null}
              <Box
                className="match-breakdown-row"
                px="md"
                py={7}
                style={{
                  background: row.emphasize ? "color-mix(in srgb, var(--mantine-color-blue-6) 8%, transparent)" : undefined,
                }}
              >
                <Text size="xs" fw={row.emphasize ? 800 : 600} c="red" ta="right">
                  {row.red}
                </Text>
                <Text size="xs" c="dimmed" ta="center">
                  {row.label}
                </Text>
                <Text size="xs" fw={row.emphasize ? 800 : 600} c="blue" ta="left">
                  {row.blue}
                </Text>
              </Box>
            </Box>
          );
        })}

        {played ? (
          <Box className="match-breakdown-row" px="md" py={10}>
            <Text fw={800} c="red" ta="right">{match.red_score}</Text>
            <Text size="sm" fw={800} ta="center">Total</Text>
            <Text fw={800} c="blue" ta="left">{match.blue_score}</Text>
          </Box>
        ) : null}
      </Box>

    </Stack>
  );
}

export function MatchRpOdds({
  match,
  year,
  names,
}: {
  match: MatchResponse;
  year: number;
  names?: string[];
}) {
  const rp = rpNames(year, names);
  if (!rp.length) return null;
  return (
    <Box
      style={{
        border: "1px solid var(--mantine-color-default-border)",
        borderRadius: 20,
        background: "var(--mantine-color-default)",
        padding: "14px 16px",
      }}
    >
      <Text size="xs" fw={800} tt="uppercase" c="dimmed" mb="sm">
        Ranking point odds
      </Text>
      <SimpleGrid cols={{ base: 1, sm: rp.length > 2 ? 3 : 2 }} spacing="md">
        {rp.map((name, i) => (
          <Box key={name}>
            <Text size="sm" fw={700} mb={6}>{name}</Text>
            <Group justify="space-between" mb={4}>
              <Text size="sm" c="red" fw={700}>Red {pct(match.red_rp_probs?.[i])}</Text>
              <Text size="xs" c="dimmed">
                {match.red_bonus_rp?.[i] == null ? "—" : match.red_bonus_rp[i] ? "Earned" : "Missed"}
              </Text>
            </Group>
            <Group justify="space-between">
              <Text size="sm" c="blue" fw={700}>Blue {pct(match.blue_rp_probs?.[i])}</Text>
              <Text size="xs" c="dimmed">
                {match.blue_bonus_rp?.[i] == null ? "—" : match.blue_bonus_rp[i] ? "Earned" : "Missed"}
              </Text>
            </Group>
          </Box>
        ))}
      </SimpleGrid>
    </Box>
  );
}

function PhaseBar({
  color,
  phase,
  scale,
}: {
  color: "red" | "blue";
  phase: { auto: number; teleop: number; endgame: number; fouls: number };
  scale: number;
}) {
  return (
    <Group gap="sm" wrap="nowrap">
      <Text size="xs" fw={800} tt="uppercase" c={color} w={36}>{color}</Text>
      <Box style={{ flex: 1, display: "flex", height: 10, borderRadius: 99, overflow: "hidden", background: "var(--mantine-color-default-hover)" }}>
        {PHASES.map((item) => {
          const value = phase[item.key];
          if (!value) return null;
          return <Box key={item.key} style={{ width: `${(value / scale) * 100}%`, background: item.color }} />;
        })}
      </Box>
      <Text size="xs" c="dimmed" style={{ whiteSpace: "nowrap" }}>
        {phase.auto} · {phase.teleop} · {phase.endgame} · {phase.fouls}
      </Text>
    </Group>
  );
}
