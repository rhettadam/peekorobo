import { Group, Text, Tooltip } from "@mantine/core";

/** Bonus ranking-point dots. Solid means earned. A yellow ring means predicted at 50% or better. */
export function RpDots({
  names,
  actual,
  probs,
  predicted = false,
}: {
  names: string[];
  actual?: boolean[] | null;
  probs?: number[] | null;
  predicted?: boolean;
}) {
  const count = Math.max(names.length, actual?.length ?? 0, probs?.length ?? 0);
  if (!count) return null;
  if (!predicted && !actual) return null;
  if (predicted && !probs) return null;

  return (
    <Group gap={3} wrap="nowrap" component="span" style={{ display: "inline-flex" }}>
      {Array.from({ length: count }, (_, i) => {
        const name = names[i] ?? `RP ${i + 1}`;
        const earned = actual?.[i];
        const prob = probs?.[i];
        const on = predicted ? (prob ?? 0) >= 0.5 : Boolean(earned);
        const label = predicted
          ? `${name}: ${prob == null ? "no prediction" : `${Math.round(prob * 100)}%`}`
          : `${name}: ${earned == null ? "unknown" : earned ? "earned" : "missed"}`;
        return (
          <Tooltip key={`${name}-${i}`} label={label} withArrow>
            <Text
              span
              aria-label={label}
              style={{
                width: 8,
                height: 8,
                borderRadius: 99,
                display: "inline-block",
                background: on && !predicted ? "var(--mantine-color-yellow-5)" : "transparent",
                border: `1.5px solid ${on ? "var(--mantine-color-yellow-5)" : "var(--mantine-color-gray-5)"}`,
                opacity: predicted && prob != null ? 0.4 + prob * 0.6 : 1,
              }}
            />
          </Tooltip>
        );
      })}
    </Group>
  );
}
