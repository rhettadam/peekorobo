import { LineChart } from "@mantine/charts";

const LR_HI = 0.42253237309692987;
const LR_LO = 0.060869565217391265;
const K = 2.373765910333257;
const UNC = 0.3717391304347823;
const UNC_N = 1.028035429665981;

function learningRate(matchesPlayed: number): number {
  if (matchesPlayed <= 0) return LR_HI;
  if (matchesPlayed >= 60) return LR_LO;
  return LR_HI + (LR_LO - LR_HI) * (matchesPlayed / 60);
}

function winCurve(matchesPlayed: number): number {
  const uncertainty = 1 / (1 + matchesPlayed / UNC_N);
  return K / (1 + UNC * uncertainty);
}

function winProbability(margin: number, matchesPlayed: number, spread: number): number {
  const k = winCurve(matchesPlayed);
  return 1 / (1 + Math.exp((-k * margin) / spread));
}

const learningData = Array.from({ length: 31 }, (_, index) => {
  const matches = index * 2;
  return {
    matches,
    "Learning rate": Number((learningRate(matches) * 100).toFixed(1)),
  };
});

const winData = Array.from({ length: 17 }, (_, index) => {
  const margin = -40 + index * 5;
  return {
    margin,
    "No matches yet": Number((winProbability(margin, 0, 30) * 100).toFixed(1)),
    "24 matches each": Number((winProbability(margin, 24, 30) * 100).toFixed(1)),
  };
});

export function LearningRateChart() {
  return (
    <figure className="blog-figure">
      <LineChart
        h={280}
        data={learningData}
        strokeWidth={3}
        lineChartProps={{ margin: { top: 8, right: 12, bottom: 18, left: 18 } }}
        dataKey="matches"
        series={[{ name: "Learning rate", color: "#e0b400" }]}
        curveType="linear"
        withDots={false}
        gridAxis="xy"
        xAxisLabel="Qualification matches already played"
        yAxisLabel="Percent of the error applied"
        valueFormatter={(value) => `${value}%`}
        yAxisProps={{ domain: [0, 50] }}
      />
      <figcaption>
        Qualification learning rate after each match already played. A robot moves by this fraction
        of its share of the alliance error. The rate falls from 42.3% to 6.1% over the first 60
        qualification matches, then stays there.
      </figcaption>
    </figure>
  );
}

export function WinProbabilityChart() {
  return (
    <figure className="blog-figure">
      <LineChart
        h={300}
        data={winData}
        strokeWidth={3}
        lineChartProps={{ margin: { top: 8, right: 12, bottom: 18, left: 12 } }}
        dataKey="margin"
        series={[
          { name: "No matches yet", color: "#7aa2c8" },
          { name: "24 matches each", color: "#e0b400" },
        ]}
        curveType="monotone"
        withDots={false}
        gridAxis="xy"
        withLegend
        xAxisLabel="Predicted score margin"
        yAxisLabel="Red win probability"
        valueFormatter={(value) => `${value}%`}
        yAxisProps={{ domain: [0, 100] }}
      />
      <figcaption>
        Red win probability for a predicted margin, with a season spread of 30 points and predicted
        scores near the season average. The flatter curve is six teams that have not played yet. The
        steeper curve is six teams with 24 qualification matches each. Win skill is left at zero.
      </figcaption>
    </figure>
  );
}
