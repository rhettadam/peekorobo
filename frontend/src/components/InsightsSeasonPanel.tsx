import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import {
  Anchor,
  Badge,
  Box,
  Button,
  Card,
  Group,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { BarChart, ScatterChart } from "@mantine/charts";
import { IconBook, IconBrandYoutube, IconPlayerPlay } from "@tabler/icons-react";
import { Link } from "react-router-dom";
import { useEventInsights, useEvents, useSeasonInsights } from "../api/queries";
import { ErrorState, LoadingState } from "./StateWrappers";
import { InsightBoard } from "./InsightBoard";
import { TeamName } from "./TeamName";
import { gameLogo } from "../lib/assets";
import { formatNumber } from "../lib/format";
import { gameLogoBannerStyle, useGameLogoColors } from "../lib/gameLogoColors";
import type {
  AllianceInsightRow,
  FrcGameInfo,
  MatchInsightRow,
  SeasonTeamPoint,
  TeamMetricRow,
  UpsetInsightRow,
} from "../types/api";

function youtubeId(url: string | null | undefined): string | null {
  if (!url || url === "#") return null;
  const byParam = url.match(/[?&]v=([^&]+)/);
  if (byParam) return byParam[1];
  const short = url.match(/youtu\.be\/([^?&]+)/);
  if (short) return short[1];
  const embed = url.match(/embed\/([^?&]+)/);
  if (embed) return embed[1];
  return url.includes("/") || url.includes("=") ? null : url;
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <Card withBorder padding="md" radius="md">
      <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
        {label}
      </Text>
      <Text fz={26} fw={700} mt={4}>
        {value}
      </Text>
    </Card>
  );
}

function ChartCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <Card withBorder padding="md" radius="md" h="100%">
      <Text fw={700}>{title}</Text>
      {subtitle ? (
        <Text size="xs" c="dimmed" mb="sm" mt={2}>
          {subtitle}
        </Text>
      ) : (
        <Text mb="sm" mt={2} style={{ height: 0 }} />
      )}
      {children}
    </Card>
  );
}

function buildHistogram(values: number[], bucketSize?: number): Array<{ bucket: string; Teams: number }> {
  if (values.length === 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const max = sorted[sorted.length - 1];
  const size = bucketSize ?? Math.max(3, Math.ceil(max / 12 / 5) * 5);
  const buckets = new Map<number, number>();
  for (const v of values) {
    const b = Math.floor(v / size) * size;
    buckets.set(b, (buckets.get(b) ?? 0) + 1);
  }
  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([start, count]) => ({ bucket: `${start}-${start + size}`, Teams: count }));
}

function teamList(teams: number[], year: number) {
  return (
    <Group gap={6} wrap="nowrap">
      {teams.map((team) => (
        <TeamName key={team} teamNumber={team} numberOnly year={year} />
      ))}
    </Group>
  );
}

function matchLink(row: { event_key: string; match_key: string; event_name: string; label: string }) {
  return (
    <Stack gap={0}>
      <Anchor component={Link} to={`/match/${row.event_key}/${row.match_key}`} size="sm">
        {row.label}
      </Anchor>
      <Text size="xs" c="dimmed" lineClamp={1}>
        {row.event_name}
      </Text>
    </Stack>
  );
}

const METRICS = [
  { value: "ace", label: "ACE" },
  { value: "auto", label: "Auto" },
  { value: "teleop", label: "Teleop" },
  { value: "endgame", label: "Endgame" },
  { value: "win_rate", label: "Win rate" },
  { value: "matches", label: "Matches played" },
  { value: "team_number", label: "Team number" },
] as const;

type MetricKey = (typeof METRICS)[number]["value"];

function metricValue(team: SeasonTeamPoint, key: MetricKey): number | null {
  const value = team[key];
  return typeof value === "number" ? value : null;
}

interface SeasonGameHeroProps {
  year: number;
  game: FrcGameInfo | null;
  videoId: string | null;
}

/** Game logo banner + summary + field / reveal media (matches event-page polish). */
function SeasonGameHero({ year, game, videoId }: SeasonGameHeroProps) {
  const logoColors = useGameLogoColors(year);
  const bannerStyle = gameLogoBannerStyle(logoColors);
  const manualUrl = game?.manual && game.manual !== "#" ? game.manual : null;
  const revealUrl = game?.video && game.video !== "#" ? game.video : null;

  return (
    <Stack gap="md">
      <Card
        padding="md"
        radius="lg"
        withBorder
        style={{
          background: bannerStyle.background,
          borderColor: bannerStyle.borderColor,
          overflow: "hidden",
        }}
      >
        <Group align="flex-start" wrap="wrap" gap="md">
          <Box style={{ display: "flex", alignItems: "center", flexShrink: 0 }}>
            <img
              src={gameLogo(year)}
              alt=""
              className="event-banner-logo"
              style={{ width: "auto", objectFit: "contain", display: "block" }}
              onError={(e) => (e.currentTarget.style.display = "none")}
            />
          </Box>
          <Stack gap="sm" style={{ minWidth: 0, flex: 1 }}>
            <Stack gap={6}>
              <Title order={2} fz={{ base: 26, sm: 34 }} lh={1.15}>
                {game?.name ?? `${year} FRC Season`}
              </Title>
              <Group gap="xs">
                <Badge variant="light" color="gray" radius="sm">
                  {year} Season
                </Badge>
              </Group>
            </Stack>
            {game?.summary ? (
              <Text c="dimmed" size="sm" maw={720} lh={1.65}>
                {game.summary}
              </Text>
            ) : null}
            {(manualUrl || revealUrl) && (
              <Group gap="xs" wrap="wrap">
                {manualUrl ? (
                  <Button
                    component="a"
                    href={manualUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    size="compact-sm"
                    variant="default"
                    leftSection={<IconBook size={14} />}
                  >
                    Game Manual
                  </Button>
                ) : null}
                {revealUrl ? (
                  <Button
                    component="a"
                    href={revealUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    size="compact-sm"
                    variant="light"
                    color="red"
                    leftSection={<IconBrandYoutube size={14} />}
                  >
                    Game Reveal
                  </Button>
                ) : null}
              </Group>
            )}
          </Stack>
        </Group>
      </Card>

      <SimpleGrid cols={{ base: 1, md: videoId ? 2 : 1 }} spacing="md">
        <Card withBorder padding="md" radius="md">
          <Box
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              minHeight: 160,
              maxHeight: 320,
            }}
          >
            <img
              src={gameLogo(year, true)}
              alt={`${year} field diagram`}
              style={{
                width: "100%",
                maxHeight: 300,
                objectFit: "contain",
                borderRadius: 6,
              }}
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
          </Box>
        </Card>

        {videoId && revealUrl ? (
          <Card withBorder padding={0} radius="md" style={{ overflow: "hidden" }}>
            <Anchor
              href={revealUrl}
              target="_blank"
              rel="noopener noreferrer"
              underline="never"
              style={{ display: "block", position: "relative" }}
            >
              <img
                src={`https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`}
                alt="Game reveal video"
                style={{
                  width: "100%",
                  aspectRatio: "16 / 9",
                  objectFit: "cover",
                  display: "block",
                }}
                onError={(e) => {
                  e.currentTarget.src = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
                }}
              />
              <Box
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background:
                    "linear-gradient(to top, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.15) 50%, rgba(0,0,0,0.1) 100%)",
                }}
              >
                <Box
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: "50%",
                    background: "rgba(255,0,0,0.92)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    boxShadow: "0 4px 20px rgba(0,0,0,0.35)",
                  }}
                >
                  <IconPlayerPlay size={28} color="#fff" fill="#fff" style={{ marginLeft: 3 }} />
                </Box>
              </Box>
              <Text
                size="xs"
                fw={600}
                c="white"
                style={{
                  position: "absolute",
                  left: 12,
                  bottom: 10,
                  textShadow: "0 1px 4px rgba(0,0,0,0.8)",
                }}
              >
                Official game reveal
              </Text>
            </Anchor>
          </Card>
        ) : null}
      </SimpleGrid>
    </Stack>
  );
}

interface InsightsSeasonPanelProps {
  year: number;
  game: FrcGameInfo | null;
}

/** Season insights: match records, team leaders, places, charts, and prediction splits. */
export function InsightsSeasonPanel({ year, game }: InsightsSeasonPanelProps) {
  const insights = useSeasonInsights(year);
  const eventInsights = useEventInsights(year);
  const eventsQuery = useEvents(year);
  const [xMetric, setXMetric] = useState<MetricKey>("auto");
  const [yMetric, setYMetric] = useState<MetricKey>("teleop");
  const videoId = youtubeId(game?.video);
  const eventName = (key: string) =>
    eventsQuery.data?.events.find((event) => event.event_key === key)?.event_data.name ?? key;

  const data = insights.data;
  const teams = data?.teams ?? [];

  const charts = useMemo(() => {
    const ace = teams.map((t) => t.ace).filter((v): v is number => v != null);
    const matches = teams.map((t) => t.matches).filter((v) => v > 0);
    const winRates = teams.map((t) => t.win_rate).filter((v): v is number => v != null);
    const strength = teams
      .filter((t) => t.ace != null)
      .map((t) => ({ team: t.team_number, ace: t.ace as number }));
    const compare = teams
      .map((t) => {
        const x = metricValue(t, xMetric);
        const y = metricValue(t, yMetric);
        return x == null || y == null ? null : { x, y };
      })
      .filter((p): p is { x: number; y: number } => p != null);
    return {
      ace: buildHistogram(ace),
      matches: buildHistogram(matches, 5),
      winRate: buildHistogram(winRates, 10),
      strength,
      compare,
    };
  }, [teams, xMetric, yMetric]);

  if (insights.isLoading) return <LoadingState label={`Loading ${year} insights...`} />;
  if (insights.error) return <ErrorState error={insights.error} />;
  if (!data) return <Text c="dimmed">No insights available for {year}.</Text>;

  const pred = data.predictions.summary;
  const foulNote = data.foul_data
    ? "No-foul scores subtract foul and adjustment points awarded to that alliance."
    : "Foul breakdowns are unavailable for this season, so no-foul tables are empty.";

  const matchColumns = (score: (row: MatchInsightRow) => string) => [
    { key: "match", header: "Match", render: (row: MatchInsightRow) => matchLink(row) },
    {
      key: "alliances",
      header: "Alliances",
      render: (row: MatchInsightRow) => (
        <Stack gap={2}>
          {teamList(row.red_teams, year)}
          {teamList(row.blue_teams, year)}
        </Stack>
      ),
    },
    { key: "score", header: "Score", align: "right" as const, render: (row: MatchInsightRow) => score(row) },
  ];

  const allianceColumns = (score: (row: AllianceInsightRow) => string) => [
    { key: "match", header: "Match", render: (row: AllianceInsightRow) => matchLink(row) },
    { key: "teams", header: "Alliance", render: (row: AllianceInsightRow) => teamList(row.teams, year) },
    { key: "score", header: "Score", align: "right" as const, render: (row: AllianceInsightRow) => score(row) },
  ];

  const teamColumns = (header: string, format: (row: TeamMetricRow) => string) => [
    {
      key: "team",
      header: "Team",
      render: (row: TeamMetricRow) => <TeamName teamNumber={row.team_number} year={year} />,
    },
    {
      key: "value",
      header,
      align: "right" as const,
      render: (row: TeamMetricRow) => (
        <Stack gap={0} align="flex-end">
          <Text fw={700} size="sm">
            {format(row)}
          </Text>
          {row.detail ? (
            <Text size="xs" c="dimmed">
              {row.detail}
            </Text>
          ) : null}
        </Stack>
      ),
    },
  ];

  return (
    <Stack gap="lg">
      <SeasonGameHero year={year} game={game} videoId={videoId} />

      <Stack gap="xs">
        <Title order={3}>{year} season</Title>
        <Text size="sm" c="dimmed">
          Official matches only. Offseason and preseason are left out of the records below. {foulNote}
        </Text>
      </Stack>

      <SimpleGrid cols={{ base: 2, sm: 3, md: 6 }} spacing="sm">
        <StatCard label="Official matches" value={data.official_matches.toLocaleString()} />
        <StatCard label="Rated teams" value={teams.length.toLocaleString()} />
        <StatCard label="Winner accuracy" value={pred.pct != null ? `${pred.pct.toFixed(1)}%` : "—"} />
        <StatCard label="Brier score" value={pred.brier != null ? pred.brier.toFixed(3) : "—"} />
        <StatCard label="Upset rate" value={pred.upset_pct != null ? `${pred.upset_pct.toFixed(1)}%` : "—"} />
        <StatCard
          label="District / regional ACE"
          value={`${formatNumber(data.district.mean_ace, 1)} / ${formatNumber(data.regional.mean_ace, 1)}`}
        />
      </SimpleGrid>

      <Title order={3}>Match records</Title>
      <div className="insight-grid">
        <InsightBoard
          title="Highest combined scores"
          subtitle="Red plus blue, fouls included"
          rows={data.combined_scores}
          columns={matchColumns((row) => `${row.red_score}–${row.blue_score} (${row.combined})`)}
        />
        <InsightBoard
          title="Highest combined scores, no fouls"
          subtitle="Same matches with foul points removed"
          rows={data.combined_scores_nofoul}
          columns={matchColumns((row) => formatNumber(row.combined_nofoul, 0))}
          empty={foulNote}
        />
        <InsightBoard
          title="Highest alliance scores"
          subtitle="One alliance, fouls included"
          rows={data.alliance_scores}
          columns={allianceColumns((row) => String(row.score))}
        />
        <InsightBoard
          title="Highest alliance scores, no fouls"
          subtitle="One alliance with foul points removed"
          rows={data.alliance_scores_nofoul}
          columns={allianceColumns((row) => formatNumber(row.nofoul, 0))}
          empty={foulNote}
        />
        <InsightBoard
          title="Highest losing scores"
          subtitle="Alliances that scored a lot and still lost"
          rows={data.losing_scores}
          columns={allianceColumns((row) => `${row.score} lost to ${row.opponent_score}`)}
        />
        <InsightBoard
          title="Biggest blowouts"
          subtitle="Largest winning margin"
          rows={data.blowouts}
          columns={matchColumns((row) => `${row.margin} (${row.red_score}–${row.blue_score})`)}
        />
        <InsightBoard
          title="Biggest upsets"
          subtitle="Favorites that lost, ranked by how sure the prediction was"
          rows={data.upsets}
          columns={[
            { key: "match", header: "Match", render: (row: UpsetInsightRow) => matchLink(row) },
            {
              key: "favorite",
              header: "Favorite",
              render: (row: UpsetInsightRow) =>
                `${row.favorite} ${(row.favorite_prob * 100).toFixed(1)}%`,
            },
            {
              key: "score",
              header: "Score",
              align: "right",
              render: (row: UpsetInsightRow) => `${row.red_score}–${row.blue_score}`,
            },
          ]}
        />
      </div>

      <Title order={3}>Team leaders</Title>
      <div className="insight-grid">
        <InsightBoard title="Highest ACE" rows={data.ace} columns={teamColumns("ACE", (row) => formatNumber(row.value, 1))} />
        <InsightBoard title="Highest auto" rows={data.auto} columns={teamColumns("Auto", (row) => formatNumber(row.value, 1))} />
        <InsightBoard title="Highest teleop" rows={data.teleop} columns={teamColumns("Teleop", (row) => formatNumber(row.value, 1))} />
        <InsightBoard title="Highest endgame" rows={data.endgame} columns={teamColumns("Endgame", (row) => formatNumber(row.value, 1))} />
        <InsightBoard
          title="Most wins"
          subtitle="Teams with at least 10 official matches"
          rows={data.most_wins}
          columns={teamColumns("Wins", (row) => String(row.value))}
        />
        <InsightBoard
          title="Best win rate"
          subtitle="Teams with at least 10 official matches"
          rows={data.best_win_rate}
          columns={teamColumns("Win rate", (row) => `${row.value.toFixed(1)}%`)}
        />
        <InsightBoard
          title="Most losses"
          subtitle="Teams with at least 10 official matches"
          rows={data.most_losses}
          columns={teamColumns("Losses", (row) => String(row.value))}
        />
        <InsightBoard
          title="Win rate most above prediction"
          subtitle="Actual win rate minus average predicted win chance"
          rows={data.above_prediction}
          columns={teamColumns("Gap", (row) => `+${row.value.toFixed(1)}`)}
        />
        <InsightBoard
          title="Win rate most below prediction"
          subtitle="Teams that won less often than ACE expected"
          rows={data.below_prediction}
          columns={teamColumns("Gap", (row) => row.value.toFixed(1))}
        />
        <InsightBoard
          title="Most blue banners"
          subtitle="Winner, Impact, Chairman's, and Woodie Flowers awards this season"
          rows={data.banners}
          columns={teamColumns("Banners", (row) => String(row.value))}
        />
      </div>

      <Title order={3}>Where the strength is</Title>
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
        <StatCard
          label={`District teams (${data.district.teams.toLocaleString()})`}
          value={`${formatNumber(data.district.mean_ace, 1)} ACE`}
        />
        <StatCard
          label={`Regional teams (${data.regional.teams.toLocaleString()})`}
          value={`${formatNumber(data.regional.mean_ace, 1)} ACE`}
        />
      </SimpleGrid>
      <div className="insight-grid">
        <InsightBoard
          title="Strongest countries"
          subtitle="Mean ACE of each country's top 10 teams, minimum 5 rated teams"
          rows={data.countries}
          columns={[
            { key: "country", header: "Country", render: (row) => row.country },
            { key: "teams", header: "Teams", align: "right", render: (row) => String(row.teams) },
            { key: "ace", header: "Top 10 ACE", align: "right", render: (row) => formatNumber(row.mean_ace, 1) },
            {
              key: "best",
              header: "Best team",
              render: (row) => <TeamName teamNumber={row.best_team} year={year} />,
            },
          ]}
        />
        <ChartCard title="Where the best teams come from" subtitle="Countries of the top 50 ACE teams">
          <BarChart
            h={280}
            data={data.best_team_origins.map((row) => ({ country: row.country, Teams: row.count }))}
            dataKey="country"
            series={[{ name: "Teams", color: "peeko.6" }]}
            gridAxis="y"
          />
        </ChartCard>
      </div>

      <Title order={3}>Charts</Title>
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <ChartCard title="Compare" subtitle="Pick any two season stats">
          <Group gap="sm" mb="sm" grow>
            <Select
              label="X axis"
              data={[...METRICS]}
              value={xMetric}
              onChange={(value) => value && setXMetric(value as MetricKey)}
              allowDeselect={false}
            />
            <Select
              label="Y axis"
              data={[...METRICS]}
              value={yMetric}
              onChange={(value) => value && setYMetric(value as MetricKey)}
              allowDeselect={false}
            />
          </Group>
          {charts.compare.length > 0 ? (
            <ScatterChart
              h={280}
              data={[{ name: "Teams", color: "peeko.5", data: charts.compare }]}
              dataKey={{ x: "x", y: "y" }}
              xAxisLabel={METRICS.find((m) => m.value === xMetric)?.label}
              yAxisLabel={METRICS.find((m) => m.value === yMetric)?.label}
              gridAxis="xy"
            />
          ) : (
            <Text size="sm" c="dimmed">
              Not enough data for this comparison.
            </Text>
          )}
        </ChartCard>
        <ChartCard title="Strength by team number" subtitle="ACE against team number">
          {charts.strength.length > 0 ? (
            <ScatterChart
              h={280}
              data={[{ name: "Teams", color: "orange.5", data: charts.strength }]}
              dataKey={{ x: "team", y: "ace" }}
              xAxisLabel="Team"
              yAxisLabel="ACE"
              gridAxis="xy"
            />
          ) : (
            <Text size="sm" c="dimmed">
              No ACE data.
            </Text>
          )}
        </ChartCard>
        <ChartCard title="ACE distribution">
          <BarChart h={240} data={charts.ace} dataKey="bucket" series={[{ name: "Teams", color: "peeko.6" }]} gridAxis="y" />
        </ChartCard>
        <ChartCard title="Matches played" subtitle="How many official matches teams played">
          <BarChart h={240} data={charts.matches} dataKey="bucket" series={[{ name: "Teams", color: "blue.5" }]} gridAxis="y" />
        </ChartCard>
        <ChartCard title="Win rate distribution">
          <BarChart h={240} data={charts.winRate} dataKey="bucket" series={[{ name: "Teams", color: "teal.5" }]} gridAxis="y" />
        </ChartCard>
        <ChartCard title="District vs regional" subtitle="Mean ACE this season">
          <BarChart
            h={240}
            data={[
              { group: "District", ACE: data.district.mean_ace ?? 0 },
              { group: "Regional", ACE: data.regional.mean_ace ?? 0 },
            ]}
            dataKey="group"
            series={[{ name: "ACE", color: "violet.5" }]}
            gridAxis="y"
          />
        </ChartCard>
      </SimpleGrid>

      <Title order={3}>Prediction accuracy</Title>
      <Text size="sm" c="dimmed">
        Share of official matches where ACE called the winner.
      </Text>
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <ChartCard title="By week">
          <BarChart
            h={240}
            data={data.predictions.by_week.map((row) => ({ label: row.label, Accuracy: row.pct ?? 0 }))}
            dataKey="label"
            series={[{ name: "Accuracy", color: "teal.5" }]}
            gridAxis="y"
            valueFormatter={(v) => `${v}%`}
          />
        </ChartCard>
        <ChartCard title="By match type">
          <BarChart
            h={240}
            data={data.predictions.by_comp_level.map((row) => ({ label: row.label, Accuracy: row.pct ?? 0 }))}
            dataKey="label"
            series={[{ name: "Accuracy", color: "violet.5" }]}
            gridAxis="y"
            valueFormatter={(v) => `${v}%`}
          />
        </ChartCard>
        <ChartCard title="By event type">
          <BarChart
            h={260}
            data={data.predictions.by_event_type.map((row) => ({ label: row.label, Accuracy: row.pct ?? 0 }))}
            dataKey="label"
            series={[{ name: "Accuracy", color: "pink.5" }]}
            gridAxis="y"
            valueFormatter={(v) => `${v}%`}
          />
        </ChartCard>
        <ChartCard title="By country" subtitle="Event countries with at least 20 predicted matches">
          <BarChart
            h={260}
            data={data.predictions.by_country.map((row) => ({ label: row.label, Accuracy: row.pct ?? 0 }))}
            dataKey="label"
            series={[{ name: "Accuracy", color: "orange.5" }]}
            gridAxis="y"
            valueFormatter={(v) => `${v}%`}
          />
        </ChartCard>
      </SimpleGrid>
      <div className="insight-grid">
        <InsightBoard
          title="Accuracy by district"
          subtitle="District events with at least 10 predicted matches"
          rows={data.predictions.by_district}
          columns={[
            { key: "district", header: "District", render: (row) => row.label },
            { key: "matches", header: "Matches", align: "right", render: (row) => String(row.total) },
            {
              key: "pct",
              header: "Accuracy",
              align: "right",
              render: (row) => (row.pct != null ? `${row.pct.toFixed(1)}%` : "—"),
            },
          ]}
        />
        <InsightBoard
          title="Accuracy by country"
          rows={data.predictions.by_country}
          columns={[
            { key: "country", header: "Country", render: (row) => row.label },
            { key: "matches", header: "Matches", align: "right", render: (row) => String(row.total) },
            {
              key: "pct",
              header: "Accuracy",
              align: "right",
              render: (row) => (row.pct != null ? `${row.pct.toFixed(1)}%` : "—"),
            },
          ]}
        />
      </div>

      <Stack gap="sm">
        <Title order={3}>Strongest events</Title>
        <Text size="sm" c="dimmed">
          Events ranked by the highest event ACE. Top 8 and top 24 are the mean ACE of those slices of the field.
        </Text>
        <InsightBoard
          title="Event ACE"
          rows={[...(eventInsights.data?.events ?? [])].sort((a, b) => b.max_ace - a.max_ace)}
          columns={[
            {
              key: "event",
              header: "Event",
              render: (row) => (
                <Anchor component={Link} to={`/event/${row.event_key}`} size="sm">
                  {eventName(row.event_key)}
                </Anchor>
              ),
            },
            { key: "max", header: "Max ACE", align: "right", render: (row) => formatNumber(row.max_ace, 1) },
            { key: "top8", header: "Top 8", align: "right", render: (row) => formatNumber(row.top8_ace, 1) },
            { key: "mean", header: "Mean", align: "right", render: (row) => formatNumber(row.mean_ace, 1) },
          ]}
        />
      </Stack>
    </Stack>
  );
}
