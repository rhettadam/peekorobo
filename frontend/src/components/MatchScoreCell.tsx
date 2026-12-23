import { Group, Text } from "@mantine/core";
import type { MatchResponse } from "../types/api";
import { formatPredictedTime } from "../lib/format";
import { isPlayed, predictedMatchScores } from "../lib/prediction";
import { RpDots } from "./RpDots";

type AceMap = Map<number, number | null | undefined>;

/** Actual match score (or scheduled time / TBD if unplayed). */
export function MatchActualScoreCell({ match }: { match: MatchResponse }) {
  const played = isPlayed(match);
  if (played) {
    const redWin = match.winning_alliance === "red";
    const blueWin = match.winning_alliance === "blue";
    return (
      <Text span size="sm" style={{ whiteSpace: "nowrap" }}>
        <Text fw={redWin ? 700 : 400} c={redWin ? "red" : undefined} span>
          {match.red_score}
        </Text>
        {" - "}
        <Text fw={blueWin ? 700 : 400} c={blueWin ? "blue" : undefined} span>
          {match.blue_score}
        </Text>
      </Text>
    );
  }
  const when = formatPredictedTime(match.predicted_time);
  return (
    <Text
      c="dimmed"
      span
      size="sm"
      title={when ? "Predicted start (local time)" : undefined}
    >
      {when ?? "TBD"}
    </Text>
  );
}

/** Predicted alliance scores = sum of pre-match ACE (DB), else event ACE sum. */
export function MatchPredScoreCell({
  match,
  aceByTeam,
}: {
  match: MatchResponse;
  aceByTeam?: AceMap;
}) {
  const pred = predictedMatchScores(match, aceByTeam);
  if (!pred) {
    return (
      <Text c="dimmed" span>
        –
      </Text>
    );
  }
  const redWin = pred.red > pred.blue;
  const blueWin = pred.blue > pred.red;
  return (
    <Text
      span
      size="sm"
      title="Pre-match alliance strength (sum of ACE ratings, not game points)"
      style={{ whiteSpace: "nowrap" }}
    >
      <Text fw={redWin ? 700 : 400} c={redWin ? "red" : undefined} span>
        {Math.round(pred.red)}
      </Text>
      {" - "}
      <Text fw={blueWin ? 700 : 400} c={blueWin ? "blue" : undefined} span>
        {Math.round(pred.blue)}
      </Text>
    </Text>
  );
}

/** Red and blue bonus ranking points, kept out of the score columns. */
export function MatchRpCell({
  match,
  rpNames,
  predicted = false,
}: {
  match: MatchResponse;
  rpNames?: string[];
  predicted?: boolean;
}) {
  const names = rpNames ?? [];
  if (!names.length || match.comp_level !== "qm") {
    return (
      <Text c="dimmed" span>
        –
      </Text>
    );
  }
  const redReady = predicted ? Boolean(match.red_rp_probs?.length) : Boolean(match.red_bonus_rp?.length);
  const blueReady = predicted ? Boolean(match.blue_rp_probs?.length) : Boolean(match.blue_bonus_rp?.length);
  if (!redReady && !blueReady) {
    return (
      <Text c="dimmed" span>
        –
      </Text>
    );
  }
  return (
    <Group gap={8} wrap="nowrap">
      <RpDots
        names={names}
        actual={predicted ? undefined : match.red_bonus_rp}
        probs={predicted ? match.red_rp_probs : undefined}
        predicted={predicted}
      />
      <Text span size="xs" c="dimmed">
        |
      </Text>
      <RpDots
        names={names}
        actual={predicted ? undefined : match.blue_bonus_rp}
        probs={predicted ? match.blue_rp_probs : undefined}
        predicted={predicted}
      />
    </Group>
  );
}
