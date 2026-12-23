import { useState, type ReactNode } from "react";
import { Card, Group, SegmentedControl, Text } from "@mantine/core";

const LIMITS = ["10", "25", "50", "100"];

export interface InsightColumn<T> {
  key: string;
  header: string;
  align?: "left" | "right";
  render: (row: T, index: number) => ReactNode;
}

export function InsightBoard<T>({
  title,
  subtitle,
  rows,
  columns,
  empty = "No data for this season.",
}: {
  title: string;
  subtitle?: string;
  rows: T[];
  columns: InsightColumn<T>[];
  empty?: string;
}) {
  const [limit, setLimit] = useState("10");
  const shown = rows.slice(0, Number(limit));

  return (
    <Card withBorder padding="md" radius="md" className="insight-board" h="100%">
      <Group justify="space-between" align="flex-start" gap="sm" wrap="wrap" mb="sm">
        <div>
          <Text fw={700}>{title}</Text>
          {subtitle ? (
            <Text size="xs" c="dimmed" mt={2}>
              {subtitle}
            </Text>
          ) : null}
        </div>
        {rows.length > 10 ? (
          <SegmentedControl
            size="xs"
            value={limit}
            onChange={setLimit}
            data={LIMITS}
            aria-label={`${title} row count`}
          />
        ) : null}
      </Group>
      {shown.length === 0 ? (
        <Text size="sm" c="dimmed">
          {empty}
        </Text>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="insight-table">
            <thead>
              <tr>
                <th style={{ width: 28 }}>#</th>
                {columns.map((col) => (
                  <th key={col.key} className={col.align === "right" ? "num" : undefined}>
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row, index) => (
                <tr key={index}>
                  <td>{index + 1}</td>
                  {columns.map((col) => (
                    <td key={col.key} className={col.align === "right" ? "num" : undefined}>
                      {col.render(row, index)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
