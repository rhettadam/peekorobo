import { ActionIcon, Anchor, Box, Group, Progress, Stack, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { Link } from "react-router-dom";
import type { MatchResponse } from "../types/api";
import { aceColor, contrastText, type PercentileThresholds } from "../lib/epa";
import type { PreMatchTeamDisplays } from "../lib/predictionSource";
import { rpNames } from "../lib/rp";
import { RpDots } from "./RpDots";
import { TeamAvatar } from "./TeamAvatar";
import { TeamName } from "./TeamName";

function AcePill({
  value,
  thresholds,
}: {
  value: number | null | undefined;
  thresholds: PercentileThresholds;
}) {
  const color = aceColor(value, thresholds);
  return (
    <Text
      span
      size="sm"
      fw={800}
      px={8}
      py={3}
      style={{
        borderRadius: 8,
        background: color ?? "var(--mantine-color-default-hover)",
        color: color ? contrastText(color) : "var(--mantine-color-text)",
        display: "inline-block",
        minWidth: 42,
        textAlign: "center",
      }}
    >
      {value == null ? "—" : value.toFixed(1)}
    </Text>
  );
}

export function MatchTable({
  match,
  year,
  ratings,
  thresholds,
  names,
  redPred,
  bluePred,
  redProb,
  blueProb,
  played,
  eventName,
  eventHref,
  centerLabel,
  centerNumber,
  prevHref,
  nextHref,
}: {
  match: MatchResponse;
  year: number;
  ratings: PreMatchTeamDisplays | null;
  thresholds: PercentileThresholds;
  names?: string[];
  redPred: number | null;
  bluePred: number | null;
  redProb: number | null;
  blueProb: number | null;
  played: boolean;
  eventName: string;
  eventHref: string;
  centerLabel: string;
  centerNumber: string;
  prevHref: string | null;
  nextHref: string | null;
}) {
  const rp = rpNames(year, names);
  const redWin = match.winning_alliance === "red";
  const blueWin = match.winning_alliance === "blue";
  const compact = Boolean(useMediaQuery("(max-width: 48em)"));
  const redHead = {
    color: "red" as const,
    won: redWin,
    played,
    score: match.red_score,
    predicted: redPred,
    teams: match.red_teams,
    year,
    ratings,
    thresholds,
    names: rp,
    bonus: match.red_bonus_rp,
    dq: match.dq_teams,
  };
  const blueHead = {
    color: "blue" as const,
    won: blueWin,
    played,
    score: match.blue_score,
    predicted: bluePred,
    teams: match.blue_teams,
    year,
    ratings,
    thresholds,
    names: rp,
    bonus: match.blue_bonus_rp,
    dq: match.dq_teams,
  };

  return (
    <Box
      px={{ base: "sm", sm: "xl" }}
      py="lg"
      style={{
        border: "1px solid var(--mantine-color-default-border)",
        borderRadius: 20,
        background: "var(--mantine-color-default)",
      }}
    >
      <Anchor
        component={Link}
        to={eventHref}
        ta="center"
        fw={800}
        fz={{ base: 18, sm: 24 }}
        mb="md"
        style={{ display: "block", color: "var(--mantine-color-text)" }}
      >
        {eventName}
      </Anchor>

      {compact ? (
        <Stack gap="md">
          <Group justify="space-between" align="center" gap={6} wrap="nowrap">
            <MatchNav href={prevHref} label="Previous match" direction="prev" />
            <AllianceScore {...redHead} />
            <MatchCenter label={centerLabel} number={centerNumber} />
            <AllianceScore {...blueHead} />
            <MatchNav href={nextHref} label="Next match" direction="next" />
          </Group>
          <Stack gap="sm">
            <AllianceTeams {...redHead} compact />
            <AllianceTeams {...blueHead} compact />
          </Stack>
          <MatchOdds redProb={redProb} blueProb={blueProb} redPred={redPred} bluePred={bluePred} />
        </Stack>
      ) : (
        <Group justify="space-between" align="center" gap="lg" wrap="nowrap">
          <MatchNav href={prevHref} label="Previous match" direction="prev" />
          <Stack gap="lg" style={{ flex: 1, minWidth: 0 }}>
            <Group justify="space-between" align="center" gap="xl" wrap="nowrap">
              <AllianceHead {...redHead} />
              <MatchCenter label={centerLabel} number={centerNumber} />
              <AllianceHead {...blueHead} />
            </Group>
            <MatchOdds redProb={redProb} blueProb={blueProb} redPred={redPred} bluePred={bluePred} />
          </Stack>
          <MatchNav href={nextHref} label="Next match" direction="next" />
        </Group>
      )}
    </Box>
  );
}

function MatchCenter({ label, number }: { label: string; number: string }) {
  return (
    <Stack gap={0} align="center" style={{ flex: "0 0 auto" }}>
      <Text fz={{ base: 16, sm: 22 }} fw={900} tt="uppercase" c="peeko" lh={1} lts={2}>
        {label}
      </Text>
      <Text fz={{ base: 36, sm: 56 }} fw={900} lh={0.95} c="peeko">
        {number}
      </Text>
    </Stack>
  );
}

function MatchOdds({
  redProb,
  blueProb,
  redPred,
  bluePred,
}: {
  redProb: number | null;
  blueProb: number | null;
  redPred: number | null;
  bluePred: number | null;
}) {
  if (redProb == null || blueProb == null) return null;
  return (
    <Stack gap={6} w="100%">
      <Group justify="space-between" wrap="nowrap">
        <Text size="sm" fw={800} c="red">{Math.round(redProb * 100)}%</Text>
        <Text size="xs" c="dimmed" tt="uppercase" fw={700}>Pre-match odds</Text>
        <Text size="sm" fw={800} c="blue">{Math.round(blueProb * 100)}%</Text>
      </Group>
      <Progress.Root size={8} radius="xl">
        <Progress.Section value={redProb * 100} color="red" />
        <Progress.Section value={blueProb * 100} color="blue" />
      </Progress.Root>
      <Text size="sm" c="dimmed" ta="center">
        Predicted {redPred != null ? Math.round(redPred) : "—"} – {bluePred != null ? Math.round(bluePred) : "—"}
      </Text>
    </Stack>
  );
}

function MatchNav({
  href,
  label,
  direction,
}: {
  href: string | null;
  label: string;
  direction: "prev" | "next";
}) {
  const icon = direction === "prev" ? <IconChevronLeft size={32} /> : <IconChevronRight size={32} />;
  if (!href) {
    return (
      <ActionIcon className="match-nav" variant="light" size={52} radius="xl" disabled aria-label={label}>
        {icon}
      </ActionIcon>
    );
  }
  return (
    <ActionIcon
      className="match-nav"
      variant="light"
      size={52}
      radius="xl"
      component={Link}
      to={href}
      aria-label={label}
    >
      {icon}
    </ActionIcon>
  );
}

type AllianceProps = {
  color: "red" | "blue";
  won: boolean;
  played: boolean;
  score: number;
  predicted: number | null;
  teams: number[];
  year: number;
  ratings: PreMatchTeamDisplays | null;
  thresholds: PercentileThresholds;
  names: string[];
  bonus?: boolean[] | null;
  dq?: number[];
};

function AllianceHead(props: AllianceProps) {
  return (
    <Stack gap={8} align="center" style={{ minWidth: 0, flex: 1 }}>
      <AllianceScore {...props} />
      <AllianceTeams {...props} />
    </Stack>
  );
}

function AllianceScore({
  color,
  won,
  played,
  score,
  predicted,
  names,
  bonus,
}: AllianceProps) {
  const hero = played ? score : predicted != null ? Math.round(predicted) : null;
  return (
    <Stack gap={6} align="center" style={{ minWidth: 0 }}>
      <Group gap={6} wrap="nowrap">
        <Text size="xs" fw={800} tt="uppercase" c={color}>{color}</Text>
        {won ? (
          <Text
            size="xs"
            fw={800}
            px={6}
            py={1}
            style={{ borderRadius: 999, background: `var(--mantine-color-${color}-6)`, color: "white" }}
          >
            Won
          </Text>
        ) : null}
      </Group>
      <Text fz={{ base: 40, sm: 64 }} fw={800} lh={0.9} c={color} opacity={played && !won ? 0.72 : 1}>
        {hero ?? "—"}
      </Text>
      <RpDots names={names} actual={bonus} />
    </Stack>
  );
}

function AllianceTeams({
  teams,
  year,
  ratings,
  thresholds,
  dq,
  compact = false,
}: AllianceProps & { compact?: boolean }) {
  return (
    <Group gap={compact ? 8 : 36} justify="center" wrap="nowrap" mt={compact ? 0 : 4}>
      {teams.map((team) => (
        <Stack key={team} gap={4} align="center">
          <Anchor component={Link} to={`/team/${team}/${year}`} aria-label={`Team ${team}`}>
            <TeamAvatar teamNumber={team} size={compact ? 28 : 42} radius={8} bordered />
          </Anchor>
          <TeamName teamNumber={team} year={year} numberOnly fw={700} />
          <AcePill value={ratings?.[String(team)]?.ace} thresholds={thresholds} />
          {dq?.includes(team) ? <Text size="xs" c="red">DQ</Text> : null}
        </Stack>
      ))}
    </Group>
  );
}