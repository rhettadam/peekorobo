import { Anchor, Group, Text } from "@mantine/core";
import { useSiteStatus } from "../api/queries";
import { BRAND } from "../lib/assets";

function formatUpdated(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function Footer() {
  const status = useSiteStatus();

  return (
    <footer className="site-footer">
      <div className="site-footer-bubble">
        <Text size="sm" className="site-footer-updated">
          Last updated {status.isLoading ? "…" : formatUpdated(status.data?.updated_at)}
        </Text>
        <Group gap="sm" wrap="wrap" justify="center" className="site-footer-links">
          <Text size="sm" c="dimmed">
            Built With
          </Text>
          <Anchor
            size="sm"
            fw={500}
            href="https://www.thebluealliance.com/"
            target="_blank"
            rel="noopener noreferrer"
          >
            <Group gap={6} wrap="nowrap" component="span">
              <img src={BRAND.tba} alt="" height={14} style={{ display: "block" }} />
              The Blue Alliance
            </Group>
          </Anchor>
          <Text size="sm" c="dimmed">
            |
          </Text>
          <Anchor
            size="sm"
            fw={500}
            href="https://github.com/rhettadam/peekorobo"
            target="_blank"
            rel="noopener noreferrer"
          >
            <Group gap={6} wrap="nowrap" component="span">
              <img src={BRAND.github} alt="" height={14} style={{ display: "block" }} />
              GitHub
            </Group>
          </Anchor>
        </Group>
        <Text size="sm" className="site-footer-credit">
          Created by Rhett Adam
        </Text>
      </div>
    </footer>
  );
}
