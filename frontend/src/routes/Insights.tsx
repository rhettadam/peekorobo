import { useEffect, useMemo } from "react";
import { Badge, Group, Select, Stack, Text, Title } from "@mantine/core";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useFrcGames } from "../api/queries";
import { ErrorState, LoadingState } from "../components/StateWrappers";
import { InsightsOverall } from "../components/InsightsOverall";
import { InsightsSeasonPanel } from "../components/InsightsSeasonPanel";
import { availableYears } from "../lib/constants";
import { useSeasonYear } from "../year/YearContext";

/** Insights hub: the selected season by default, with Overall as a separate view. */
export function Insights() {
  const navigate = useNavigate();
  const location = useLocation();
  const { year: yearParam } = useParams();
  const { year: seasonYear } = useSeasonYear();
  const games = useFrcGames();
  const overall = location.pathname === "/insights/overall" || yearParam === "overall";

  const seasons = useMemo(() => {
    const list = games.data?.games ?? [];
    return [...list].sort((a, b) => b.year - a.year);
  }, [games.data]);

  const viewOptions = useMemo(
    () => [
      { value: "overall", label: "Overall" },
      ...availableYears().map((item) => ({ value: String(item), label: String(item) })),
    ],
    [],
  );

  const yearMatch = location.pathname.match(/^\/insights\/(\d{4})$/);
  const year = !overall && yearMatch ? Number(yearMatch[1]) : null;
  const game = useMemo(
    () => (year ? seasons.find((g) => g.year === year) ?? null : null),
    [seasons, year],
  );

  useEffect(() => {
    if (location.pathname === "/insights") navigate(`/insights/${seasonYear}`, { replace: true });
  }, [location.pathname, navigate, seasonYear]);

  useEffect(() => {
    if (overall) {
      document.title = "Overall Insights - Peekorobo";
    } else if (year && game?.name) {
      document.title = `${game.name} (${year}) - Insights - Peekorobo`;
    } else if (year) {
      document.title = `${year} Insights - Peekorobo`;
    } else {
      document.title = "Insights - Peekorobo";
    }
  }, [overall, year, game?.name]);

  if (location.pathname === "/insights") return <LoadingState label="Loading insights..." />;
  if (!overall && (!year || !Number.isFinite(year))) {
    return <ErrorState error={new Error("Unknown insights season.")} />;
  }

  return (
    <Stack gap="lg" py="md">
      <Group justify="space-between" align="flex-end" wrap="wrap" gap="md">
        <Stack gap={4} style={{ flex: "1 1 280px" }}>
          <Group gap="xs">
            <Title order={1}>Insights</Title>
            <Badge color={overall ? "cyan" : "grape"} variant="light" radius="sm">
              {overall ? "All years" : year}
            </Badge>
          </Group>
          <Text c="dimmed" maw={680}>
            {overall
              ? "All-time FRC growth, career leaders, and how district and regional teams have compared."
              : `Match records, team leaders, and prediction accuracy for ${game?.name ?? year}.`}
          </Text>
        </Stack>
        <Select
          aria-label="Insights view"
          value={overall ? "overall" : String(year ?? seasonYear)}
          data={viewOptions}
          onChange={(value) => {
            if (!value) return;
            navigate(value === "overall" ? "/insights/overall" : `/insights/${value}`);
          }}
          allowDeselect={false}
          searchable
          w={140}
          radius="xl"
          comboboxProps={{ width: 160, position: "bottom-end" }}
        />
      </Group>

      {games.error ? <ErrorState error={games.error} /> : null}

      {overall ? <InsightsOverall /> : year ? <InsightsSeasonPanel year={year} game={game} /> : null}
    </Stack>
  );
}
