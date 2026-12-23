import { useMemo } from "react";
import { Stack, Text } from "@mantine/core";
import { DataTable, type Column } from "./DataTable";
import { TeamName } from "./TeamName";
import { EmptyState } from "./StateWrappers";
import type { MatchResponse } from "../types/api";
import { buildTeamRpRows, rpNames, type TeamRpRow } from "../lib/rp";
import { formatNumber } from "../lib/format";

function formatRank(rank: number | null | undefined, count: number) {
  if (rank == null) return "—";
  return count ? `${rank.toLocaleString()} / ${count.toLocaleString()}` : rank.toLocaleString();
}

export function EventRpPanel({
  eventKey,
  year,
  matches,
  teamNumbers,
  names,
  nicknameOf,
  teamCount,
  eventRankByTeam,
  aceRankByTeam,
}: {
  eventKey: string;
  year: number | null;
  matches: MatchResponse[];
  teamNumbers: number[];
  names?: string[];
  nicknameOf: (team: number) => string;
  teamCount: number;
  eventRankByTeam: Map<number, number>;
  aceRankByTeam: Map<number, number>;
}) {
  const labels = rpNames(year, names);
  const rows = useMemo(
    () => buildTeamRpRows(matches, teamNumbers, labels.length),
    [matches, teamNumbers, labels.length],
  );

  const columns = useMemo<Column<TeamRpRow>[]>(() => {
    const bonusCols: Column<TeamRpRow>[] = labels.map((label, i) => ({
      key: `rp${i}`,
      header: label,
      width: 110,
      align: "right",
      sortValue: (r) => r.bonusRates[i],
      render: (r) =>
        r.bonusRates[i] == null
          ? "—"
          : `${r.bonusCounts[i]} · ${Math.round((r.bonusRates[i] ?? 0) * 100)}%`,
    }));
    return [
      {
        key: "eventRank",
        header: "Rank",
        width: 88,
        align: "right",
        sortValue: (r) => eventRankByTeam.get(r.teamNumber) ?? null,
        render: (r) => formatRank(eventRankByTeam.get(r.teamNumber), teamCount),
      },
      {
        key: "aceRank",
        header: "ACE Rank",
        width: 110,
        align: "right",
        sortValue: (r) => aceRankByTeam.get(r.teamNumber) ?? null,
        render: (r) => formatRank(aceRankByTeam.get(r.teamNumber), teamCount),
      },
      {
        key: "team",
        header: "Team",
        width: 320,
        clip: true,
        sortValue: (r) => r.teamNumber,
        render: (r) => (
          <div style={{ maxWidth: 300, minWidth: 0 }}>
            <TeamName teamNumber={r.teamNumber} year={year ?? undefined} />
          </div>
        ),
        exportValue: (r) => `${r.teamNumber} ${nicknameOf(r.teamNumber)}`,
      },
      { key: "matches", header: "Quals", width: 70, align: "right", sortValue: (r) => r.matches, render: (r) => r.matches },
      { key: "rp", header: "RP", width: 70, align: "right", sortValue: (r) => r.rp, render: (r) => r.rp },
      {
        key: "rpm",
        header: "RP / match",
        width: 100,
        align: "right",
        sortValue: (r) => r.rpPerMatch,
        render: (r) => formatNumber(r.rpPerMatch, 2),
      },
      ...bonusCols,
      {
        key: "xrp",
        header: "Expected RP",
        width: 110,
        align: "right",
        sortValue: (r) => r.expectedRp,
        render: (r) => formatNumber(r.expectedRp, 1),
      },
      {
        key: "err",
        header: "RP vs expected",
        width: 120,
        align: "right",
        sortValue: (r) => r.rpError,
        render: (r) => (r.rpError == null ? "—" : `${r.rpError > 0 ? "+" : ""}${r.rpError.toFixed(1)}`),
      },
    ];
  }, [labels, year, nicknameOf, teamCount, eventRankByTeam, aceRankByTeam]);

  if (!rows.length) {
    return <EmptyState>No qualification ranking points recorded yet.</EmptyState>;
  }

  return (
    <Stack gap="sm">
      <Text size="sm" c="dimmed">
        Ranking points from played qualification matches. Surrogates and disqualified robots are left
        out. Bonus columns show how many times the ranking point was earned, and the rate.
      </Text>
      <DataTable
        data={rows}
        columns={columns}
        getRowKey={(r) => r.teamNumber}
        initialSort={{ key: "rpm", dir: "desc" }}
        minWidth={1180}
        stickyHeader
        defaultPageSize={50}
        exportFileName={`${eventKey}-ranking-points`}
      />
    </Stack>
  );
}
