import { useEffect, useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { Box, Stack } from "@mantine/core";
import { useParams } from "react-router-dom";
import { apiGet } from "../api/client";
import { useEvent, useEventMatches, useEvents } from "../api/queries";
import { ErrorState, LoadingState, EmptyState } from "../components/StateWrappers";
import { MatchBreakdown, MatchRpOdds } from "../components/MatchBreakdown";
import { MatchPredictionPipeline } from "../components/MatchPredictionPipeline";
import { MatchRobots } from "../components/MatchRobots";
import { MatchTable } from "../components/MatchTable";
import { computePercentiles } from "../lib/epa";
import { yearFromEventKey } from "../lib/format";
import { predictedMatchScores } from "../lib/prediction";
import type { TeamPerfInfo, TeamPerfResponse } from "../types/api";
import {
  compareMatchesChronologically,
  computePreMatchTeamSources,
  mergePreMatchDisplays,
  sumPreMatchField,
} from "../lib/predictionSource";

export function Match() {
  const { eventKey = "", matchKey = "" } = useParams();
  const year = yearFromEventKey(eventKey) ?? undefined;
  const eventQuery = useEvent(eventKey);
  const matchesQuery = useEventMatches(eventKey);
  const yearEventsQuery = useEvents(year ?? 0);

  const sortedMatches = useMemo(
    () => [...(matchesQuery.data?.matches ?? [])].sort(compareMatchesChronologically),
    [matchesQuery.data],
  );
  const idx = sortedMatches.findIndex((m) => m.match_key === matchKey);
  const match = idx >= 0 ? sortedMatches[idx] : undefined;
  const prev = idx > 0 ? sortedMatches[idx - 1] : undefined;
  const next = idx >= 0 && idx < sortedMatches.length - 1 ? sortedMatches[idx + 1] : undefined;

  const matchTeams = useMemo(() => {
    if (!match) return [];
    return [...match.red_teams, ...match.blue_teams];
  }, [match]);

  const teamPerfQueries = useQueries({
    queries: matchTeams.map((tn) => ({
      queryKey: ["team-perfs", tn, "all"],
      queryFn: () => apiGet<TeamPerfResponse>(`/team_perfs/${tn}`),
      staleTime: 5 * 60 * 1000,
      enabled: tn > 0,
    })),
  });

  const eventsByKey = useMemo(() => {
    const map = new Map<string, { start_date: string }>();
    for (const e of yearEventsQuery.data?.events ?? []) {
      map.set(e.event_key, { start_date: e.event_data.start_date });
    }
    return map;
  }, [yearEventsQuery.data]);

  const teamSeasonPerf = useMemo(() => {
    const map = new Map<number, TeamPerfInfo>();
    if (!year) return map;
    matchTeams.forEach((tn, i) => {
      const perf = teamPerfQueries[i]?.data?.team_perfs.find((p) => p.year === year);
      if (perf) map.set(tn, perf);
    });
    return map;
  }, [matchTeams, teamPerfQueries, year]);

  const teamPriorSeasonPerf = useMemo(() => {
    const map = new Map<number, TeamPerfInfo>();
    const priorYear = year ? year - 1 : undefined;
    if (!priorYear) return map;
    matchTeams.forEach((tn, i) => {
      const perf = teamPerfQueries[i]?.data?.team_perfs.find((p) => p.year === priorYear);
      if (perf) map.set(tn, perf);
    });
    return map;
  }, [matchTeams, teamPerfQueries, year]);

  const preMatchSources = useMemo(() => {
    if (!match || !year) return null;
    return computePreMatchTeamSources({
      match,
      eventMatches: sortedMatches,
      eventKey,
      eventStartDate: eventQuery.data?.event_data.start_date ?? null,
      eventsByKey,
      teamSeasonPerf,
      teamPriorSeasonPerf,
    });
  }, [
    match,
    year,
    sortedMatches,
    eventKey,
    eventQuery.data,
    eventsByKey,
    teamSeasonPerf,
    teamPriorSeasonPerf,
  ]);

  const aceThresholds = useMemo(() => {
    const values: number[] = [];
    for (const item of sortedMatches) {
      for (const rating of Object.values(item.pre_match_teams ?? {})) {
        if (typeof rating.ace === "number") values.push(rating.ace);
      }
    }
    return computePercentiles(values);
  }, [sortedMatches]);

  const preMatchRatings = useMemo(() => {
    if (!match) return null;
    return mergePreMatchDisplays(
      match.pre_match_teams,
      preMatchSources,
      [...match.red_teams, ...match.blue_teams],
      {
        teamSeasonPerf,
        teamPriorSeasonPerf,
        eventKey,
        eventStartDate: eventQuery.data?.event_data.start_date ?? null,
        eventsByKey,
      },
    );
  }, [
    match,
    preMatchSources,
    teamSeasonPerf,
    teamPriorSeasonPerf,
    eventKey,
    eventQuery.data,
    eventsByKey,
  ]);

  useEffect(() => {
    document.title = `${matchKey} - Peekorobo`;
  }, [matchKey]);

  if (matchesQuery.isLoading) return <LoadingState label="Loading match..." />;
  if (matchesQuery.error) return <ErrorState error={matchesQuery.error} />;
  if (!match) return <EmptyState>Match not found.</EmptyState>;

  const redWin = match.winning_alliance === "red";
  const blueWin = match.winning_alliance === "blue";
  const played = match.red_score > 0 || match.blue_score > 0 || redWin || blueWin;
  const redProb = match.red_win_prob ?? null;
  const blueProb = match.blue_win_prob ?? (redProb !== null ? 1 - redProb : null);

  const breakdownRed = sumPreMatchField(preMatchRatings, match.red_teams, "ace");
  const breakdownBlue = sumPreMatchField(preMatchRatings, match.blue_teams, "ace");
  const storedPred = predictedMatchScores(match, undefined);
  const modelRed = breakdownRed ?? storedPred?.red ?? null;
  const modelBlue = breakdownBlue ?? storedPred?.blue ?? null;
  const centerLabel =
    match.comp_level === "qm"
      ? "Qual"
      : match.comp_level === "ef"
        ? "Eighth"
        : match.comp_level === "qf"
          ? "Quarter"
          : match.comp_level === "sf"
            ? "Semi"
            : "Final";
  const centerNumber =
    match.comp_level === "qm" ? String(match.match_number) : `${match.set_number}-${match.match_number}`;

  return (
    <Stack gap="md" py="md">
      {year ? (
        <MatchTable
          match={match}
          year={year}
          ratings={preMatchRatings}
          thresholds={aceThresholds}
          names={matchesQuery.data?.rp_names}
          redPred={modelRed}
          bluePred={modelBlue}
          redProb={redProb}
          blueProb={blueProb}
          played={played}
          eventName={eventQuery.data?.event_data.name ?? eventKey}
          eventHref={`/event/${eventKey}`}
          centerLabel={centerLabel}
          centerNumber={centerNumber}
          prevHref={prev ? `/match/${eventKey}/${prev.match_key}` : null}
          nextHref={next ? `/match/${eventKey}/${next.match_key}` : null}
        />
      ) : null}

      <Box
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr)",
          gap: 16,
        }}
        className="match-layout"
      >
        <Stack gap="md">
          {match.youtube_key ? (
            <Box style={{ position: "relative", aspectRatio: "16 / 9", borderRadius: 20, overflow: "hidden" }}>
              <iframe
                title="Match video"
                src={`https://www.youtube.com/embed/${match.youtube_key}`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }}
              />
            </Box>
          ) : null}
          {year ? (
            <MatchRobots
              year={year}
              redTeams={match.red_teams}
              blueTeams={match.blue_teams}
              ratings={preMatchRatings}
              thresholds={aceThresholds}
            />
          ) : null}
          {year ? (
            <MatchRpOdds
              match={match}
              year={year}
              names={matchesQuery.data?.rp_names}
            />
          ) : null}
          {year ? (
            <MatchPredictionPipeline
              match={match}
              year={year}
              ratings={preMatchRatings}
              names={matchesQuery.data?.rp_names}
              redPred={modelRed}
              bluePred={modelBlue}
            />
          ) : null}
        </Stack>
        {year ? (
          <MatchBreakdown
            key={match.match_key}
            match={match}
            year={year}
          />
        ) : null}
      </Box>
    </Stack>
  );
}
