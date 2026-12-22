// Brand colors for the component metrics shown on team and event pages.

export type MetricKey = "auto" | "teleop" | "endgame" | "ace";

export interface MetricStyle {
  label: string;
  color: string;
}

export const METRIC_STYLES: Record<MetricKey, MetricStyle> = {
  auto: { label: "Auto", color: "#1976d2" },
  teleop: { label: "Teleop", color: "#fb8c00" },
  endgame: { label: "Endgame", color: "#388e3c" },
  ace: { label: "ACE", color: "#673ab7" },
};
