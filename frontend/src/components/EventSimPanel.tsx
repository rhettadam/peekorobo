import { useEffect, useMemo, useState } from "react";
import { Box, Button, Group, SegmentedControl, Slider, Stack, Text } from "@mantine/core";
import { TeamAvatar } from "./TeamAvatar";
import { TeamName } from "./TeamName";
import { EmptyState } from "./StateWrappers";
import type { MatchResponse } from "../types/api";
import {
  nextOpenQual,
  qualificationMatches,
  qualHasResult,
  simulateEvent,
  type SimTeamResult,
} from "../lib/eventSim";
import { formatNumber } from "../lib/format";
import { allianceExpectedRp, teamAlliance } from "../lib/rp";

const ITERATIONS = ["500", "1500", "5000", "10000"];

function formatRank(rank: number | null | undefined, count: number) {
  if (rank == null) return "—";
  return count ? `${rank.toLocaleString()} / ${count.toLocaleString()}` : rank.toLocaleString();
}

export function EventSimPanel({
  year,
  matches,
  teamNumbers,
  teamCount,
  eventRankByTeam,
  aceRankByTeam,
}: {
  eventKey: string;
  year: number;
  matches: MatchResponse[];
  teamNumbers: number[];
  teamCount: number;
  eventRankByTeam: Map<number, number>;
  aceRankByTeam: Map<number, number>;
}) {
  const quals = useMemo(() => qualificationMatches(matches), [matches]);
  const maxQual = quals[quals.length - 1]?.match_number ?? 1;
  const defaultFrom = nextOpenQual(matches);
  const [fromQual, setFromQual] = useState(defaultFrom);
  const [draftQual, setDraftQual] = useState(defaultFrom);
  const [sims, setSims] = useState("1500");
  const [seed, setSeed] = useState(1);
  const [team, setTeam] = useState<number | null>(null);

  useEffect(() => {
    setFromQual(defaultFrom);
    setDraftQual(defaultFrom);
    setTeam(null);
  }, [defaultFrom]);

  const result = useMemo(
    () => simulateEvent(matches, teamNumbers, year, { sims: Number(sims), seed: 1000 + seed, fromQual }),
    [matches, teamNumbers, year, sims, seed, fromQual],
  );

  const rows = result.teams;
  const seeds = Math.min(8, result.rankCount);
  const playoff = Math.min(result.rankCount, seeds * 3);
  const selected = rows.find((row) => row.teamNumber === team) ?? rows[0];

  const schedule = useMemo(() => {
    if (!selected) return [];
    return quals.filter((match) => {
      const onTeam = match.red_teams.includes(selected.teamNumber) || match.blue_teams.includes(selected.teamNumber);
      if (!onTeam) return false;
      return match.match_number >= fromQual || !qualHasResult(match);
    });
  }, [quals, selected, fromQual]);

  if (!rows.length) {
    return <EmptyState>Simulation needs a qualification schedule.</EmptyState>;
  }

  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-end" wrap="wrap" gap="md">
        <Box style={{ flex: 1, minWidth: 220 }}>
          <Group justify="space-between" mb={4}>
            <Text size="sm" fw={700}>From qual {draftQual}</Text>
            <Text size="xs" c="dimmed">{result.lockedQuals} locked · {result.sampledQuals} sampled</Text>
          </Group>
          <Slider
            min={1}
            max={maxQual}
            step={1}
            value={draftQual}
            onChange={setDraftQual}
            onChangeEnd={setFromQual}
            label={(value) => `Qual ${value}`}
          />
        </Box>
        <Group gap="sm" align="center">
          <SegmentedControl size="xs" value={sims} onChange={setSims} data={ITERATIONS} />
          <Button variant="default" size="xs" onClick={() => setSeed((n) => n + 1)}>Rerun</Button>
        </Group>
      </Group>

      <Box className="sim-layout">
        <Box className="sim-standings">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Team</th>
                <th>Rank</th>
                <th>ACE Rank</th>
                <th>Mean</th>
                <th>Range</th>
                <th>RP</th>
                <th>Seed</th>
                <th>Pick</th>
                <th>Finish</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr
                  key={row.teamNumber}
                  className={selected?.teamNumber === row.teamNumber ? "is-selected" : undefined}
                  onClick={() => setTeam(row.teamNumber)}
                >
                  <td>{index + 1}</td>
                  <td>
                    <Group gap={8} wrap="nowrap" maw={260} style={{ minWidth: 0 }}>
                      <TeamAvatar teamNumber={row.teamNumber} size={20} radius={5} bordered />
                      <TeamName teamNumber={row.teamNumber} year={year} />
                    </Group>
                  </td>
                  <td>{formatRank(eventRankByTeam.get(row.teamNumber), teamCount)}</td>
                  <td>{formatRank(aceRankByTeam.get(row.teamNumber), teamCount)}</td>
                  <td>{formatNumber(row.meanRank, 1)}</td>
                  <td>{Math.round(row.rankP10)}–{Math.round(row.rankP90)}</td>
                  <td>{formatNumber(row.meanRp, 2)}</td>
                  <td>{row.playoffPct.toFixed(0)}%</td>
                  <td>{chance(row.rankPct, playoff).toFixed(0)}%</td>
                  <td><FinishStrip pcts={row.rankPct} seeds={seeds} playoff={playoff} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Box>

        <Stack gap="sm" className="sim-rail">
          <Box className="sim-rail-card">
            <Group justify="space-between" mb={8}>
              <Text size="xs" fw={800} tt="uppercase" c="dimmed">Rank field</Text>
              <Text size="xs" c="dimmed">Seed {seeds} · Pick {playoff}</Text>
            </Group>
            <RankField
              rows={rows}
              rankCount={result.rankCount}
              selected={selected?.teamNumber ?? null}
              seeds={seeds}
              playoff={playoff}
              onSelect={setTeam}
            />
          </Box>

          {selected ? (
            <Box className="sim-rail-card">
              <Group justify="space-between" mb={10}>
                <Group gap={8}>
                  <TeamAvatar teamNumber={selected.teamNumber} size={22} radius={5} bordered />
                  <Text size="sm" fw={800}>{selected.teamNumber}</Text>
                </Group>
                <Text size="xs" c="dimmed">Mean {formatNumber(selected.meanRank, 1)}</Text>
              </Group>
              <RoleSplit pcts={selected.rankPct} seeds={seeds} playoff={playoff} />
              <FinishBand
                pcts={selected.rankPct}
                mean={selected.meanRank}
                p10={selected.rankP10}
                p90={selected.rankP90}
                seeds={seeds}
                playoff={playoff}
              />
              <Stack gap={5} mt="sm">
                {schedule.slice(0, 4).map((match) => {
                  const color = teamAlliance(match, selected.teamNumber);
                  const win = color === "red" ? match.red_win_prob : match.blue_win_prob;
                  const rp = color ? allianceExpectedRp(match, color) : null;
                  const mates = color
                    ? (color === "red" ? match.red_teams : match.blue_teams).filter((n) => n !== selected.teamNumber)
                    : [];
                  return (
                    <Group key={match.match_key} justify="space-between" wrap="nowrap" gap="xs">
                      <Group gap={6} wrap="nowrap">
                        <Text size="xs" fw={800}>Q{match.match_number}</Text>
                        <Box className={`sim-side ${color ?? ""}`} />
                        <Text size="xs" c="dimmed">{mates.join(" · ")}</Text>
                      </Group>
                      <Text size="xs" fw={700}>
                        {win == null ? "—" : `${Math.round(win * 100)}%`}
                        {rp == null ? "" : ` · ${rp.toFixed(1)}`}
                      </Text>
                    </Group>
                  );
                })}
                {!schedule.length ? <Text size="xs" c="dimmed">No sampled quals left.</Text> : null}
              </Stack>
            </Box>
          ) : null}
        </Stack>
      </Box>
    </Stack>
  );
}

function RankField({
  rows,
  rankCount,
  selected,
  seeds,
  playoff,
  onSelect,
}: {
  rows: SimTeamResult[];
  rankCount: number;
  selected: number | null;
  seeds: number;
  playoff: number;
  onSelect: (team: number) => void;
}) {
  const labels = new Set([1, seeds, playoff, rankCount]);
  return (
    <Box className="sim-matrix" style={{ ["--sim-ranks" as string]: String(rankCount) }}>
      <Box className="sim-matrix-row sim-matrix-head">
        <span />
        {Array.from({ length: rankCount }, (_, index) => {
          const rank = index + 1;
          return (
            <span key={rank} className={cutClass(rank, seeds, playoff)}>
              {labels.has(rank) ? rank : ""}
            </span>
          );
        })}
      </Box>
      {rows.map((row) => (
        <button
          key={row.teamNumber}
          type="button"
          className={selected === row.teamNumber ? "sim-matrix-row is-selected" : "sim-matrix-row"}
          onClick={() => onSelect(row.teamNumber)}
        >
          <span>{row.teamNumber}</span>
          {row.rankPct.map((pct, index) => (
            <i
              key={index}
              className={cutClass(index + 1, seeds, playoff)}
              title={`${row.teamNumber} · rank ${index + 1} · ${pct.toFixed(1)}%`}
              style={{ background: heat(pct) }}
            />
          ))}
        </button>
      ))}
    </Box>
  );
}

function RoleSplit({ pcts, seeds, playoff }: { pcts: number[]; seeds: number; playoff: number }) {
  const captain = pcts[0] ?? 0;
  const seed = Math.max(0, chance(pcts, seeds) - captain);
  const pick = Math.max(0, chance(pcts, playoff) - chance(pcts, seeds));
  const out = Math.max(0, 100 - captain - seed - pick);
  const parts = [
    { label: "Captain", value: captain, tone: "captain" },
    { label: "Seed", value: seed, tone: "seed" },
    { label: "Pick", value: pick, tone: "pick" },
    { label: "Out", value: out, tone: "out" },
  ];
  return (
    <Box mb="sm">
      <Box className="sim-roles">
        {parts.map((part) => (
          <i key={part.tone} className={part.tone} style={{ width: `${part.value}%` }} title={`${part.label} ${part.value.toFixed(0)}%`} />
        ))}
      </Box>
      <Group justify="space-between" mt={6} gap={4}>
        {parts.map((part) => (
          <Box key={part.tone}>
            <Text size="xs" c="dimmed">{part.label}</Text>
            <Text size="xs" fw={800}>{part.value.toFixed(0)}%</Text>
          </Box>
        ))}
      </Group>
    </Box>
  );
}

function FinishBand({
  pcts,
  mean,
  p10,
  p90,
  seeds,
  playoff,
}: {
  pcts: number[];
  mean: number;
  p10: number;
  p90: number;
  seeds: number;
  playoff: number;
}) {
  const peak = Math.max(...pcts, 1);
  const count = pcts.length || 1;
  return (
    <Box className="sim-band">
      <Box className="sim-band-zones">
        <i className="zone-seed" style={{ width: `${(seeds / count) * 100}%` }} />
        <i className="zone-pick" style={{ width: `${(Math.max(0, playoff - seeds) / count) * 100}%` }} />
      </Box>
      <Box className="sim-band-bars">
        {pcts.map((pct, index) => (
          <i
            key={index}
            title={`Rank ${index + 1}: ${pct.toFixed(1)}%`}
            style={{ height: `${Math.max(pct > 0 ? 8 : 0, (pct / peak) * 100)}%` }}
          />
        ))}
      </Box>
      <i className="sim-band-range" style={{ left: `${((p10 - 1) / count) * 100}%`, width: `${(Math.max(1, p90 - p10) / count) * 100}%` }} />
      <i className="sim-band-mean" style={{ left: `${((mean - 0.5) / count) * 100}%` }} />
      <Group justify="space-between" mt={4}>
        <Text size="xs" c="dimmed">1</Text>
        <Text size="xs" c="dimmed">{Math.round(p10)}–{Math.round(p90)}</Text>
        <Text size="xs" c="dimmed">{count}</Text>
      </Group>
    </Box>
  );
}

function FinishStrip({ pcts, seeds, playoff }: { pcts: number[]; seeds: number; playoff: number }) {
  return (
    <Box className="sim-strip">
      {pcts.map((pct, index) => (
        <i
          key={index}
          className={cutClass(index + 1, seeds, playoff)}
          title={`Rank ${index + 1}: ${pct.toFixed(1)}%`}
          style={{ background: heat(pct) }}
        />
      ))}
    </Box>
  );
}

function chance(pcts: number[], through: number) {
  return pcts.slice(0, through).reduce((sum, pct) => sum + pct, 0);
}

function cutClass(rank: number, seeds: number, playoff: number) {
  if (rank === seeds) return "is-seed-cut";
  if (rank === playoff && playoff !== seeds) return "is-pick-cut";
  return undefined;
}

function heat(pct: number) {
  if (pct <= 0) return "color-mix(in srgb, var(--mantine-color-default-border) 55%, transparent)";
  const strength = Math.min(94, 22 + pct * 1.15);
  return `color-mix(in srgb, #4dabf7 ${strength}%, transparent)`;
}
