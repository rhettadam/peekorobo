import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Combobox, Text, TextInput, useCombobox } from "@mantine/core";
import { IconCalendarEvent, IconSearch } from "@tabler/icons-react";
import { useNavigate } from "react-router-dom";
import { useSearchIndex } from "../api/queries";
import { searchIndex, type EventSuggestion, type Suggestion, type TeamSuggestion } from "../api/search";
import { TeamAvatar } from "./TeamAvatar";
import { CURRENT_YEAR } from "../lib/constants";
import { useSeasonYear } from "../year/YearContext";

interface SearchBarProps {
  onNavigate?: () => void;
  onFocusChange?: (focused: boolean) => void;
  size?: string;
  variant?: "nav" | "page";
}

function suggestionHref(s: Suggestion): string {
  if (s.type === "team") {
    const year = s.lastYear ?? CURRENT_YEAR;
    return `/team/${s.teamNumber}/${year}`;
  }
  return `/event/${s.eventKey}`;
}

function suggestionKey(s: Suggestion): string {
  return s.type === "team" ? `t${s.teamNumber}` : `e${s.eventKey}`;
}

function eventTitle(s: EventSuggestion): string {
  const year = /^\d{4}/.test(s.eventKey) ? s.eventKey.slice(0, 4) : "";
  if (year && s.name.startsWith(`${year} `)) return s.name.slice(year.length + 1);
  return s.name || s.eventKey;
}

function Highlight({ text, query }: { text: string; query: string }) {
  const terms = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (!text || terms.length === 0) return text;

  const lower = text.toLowerCase();
  const marks: Array<{ start: number; end: number }> = [];
  for (const term of terms) {
    let from = 0;
    while (from < lower.length) {
      const start = lower.indexOf(term, from);
      if (start < 0) break;
      marks.push({ start, end: start + term.length });
      from = start + term.length;
    }
  }
  if (marks.length === 0) return text;

  marks.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const mark of marks) {
    const last = merged[merged.length - 1];
    if (last && mark.start <= last.end) last.end = Math.max(last.end, mark.end);
    else merged.push({ ...mark });
  }

  const parts: ReactNode[] = [];
  let cursor = 0;
  merged.forEach((mark, i) => {
    if (mark.start > cursor) parts.push(text.slice(cursor, mark.start));
    parts.push(
      <mark key={i} className="search-hit-mark">
        {text.slice(mark.start, mark.end)}
      </mark>,
    );
    cursor = mark.end;
  });
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

function TeamOption({ suggestion, query }: { suggestion: TeamSuggestion; query: string }) {
  const nickname = suggestion.nickname || `Team ${suggestion.teamNumber}`;
  return (
    <div className="search-hit">
      <TeamAvatar teamNumber={suggestion.teamNumber} size={28} radius={8} bordered />
      <div className="search-hit-copy">
        <Text className="search-hit-title" truncate>
          <Highlight text={nickname} query={query} />
        </Text>
        <Text className="search-hit-meta" truncate>
          Team <Highlight text={String(suggestion.teamNumber)} query={query} />
          {suggestion.lastYear ? ` · ${suggestion.lastYear}` : ""}
        </Text>
      </div>
    </div>
  );
}

function EventOption({ suggestion, query }: { suggestion: EventSuggestion; query: string }) {
  const year = /^\d{4}/.test(suggestion.eventKey) ? suggestion.eventKey.slice(0, 4) : "";
  return (
    <div className="search-hit">
      <span className="search-hit-icon" aria-hidden>
        <IconCalendarEvent size={16} />
      </span>
      <div className="search-hit-copy">
        <Text className="search-hit-title" truncate>
          <Highlight text={eventTitle(suggestion)} query={query} />
        </Text>
        <Text className="search-hit-meta" truncate>
          {year ? `${year} · ` : ""}
          <Highlight text={suggestion.eventKey} query={query} />
        </Text>
      </div>
    </div>
  );
}

export function SearchBar({ onNavigate, onFocusChange, size, variant = "page" }: SearchBarProps) {
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const { data: index, isLoading } = useSearchIndex();
  const { year } = useSeasonYear();
  const blurTimer = useRef<number>();
  const inputRef = useRef<HTMLInputElement>(null);
  const combobox = useCombobox({
    onDropdownClose: () => combobox.resetSelectedOption(),
    onDropdownOpen: () => combobox.selectFirstOption(),
  });
  const query = value.trim();
  const rootRef = useRef<HTMLDivElement>(null);
  const [navWidth, setNavWidth] = useState<number>();

  useEffect(() => {
    if (variant !== "nav") return;
    const bubble = rootRef.current?.closest(".nav-search");
    if (!(bubble instanceof HTMLElement)) return;
    const sync = () => setNavWidth(bubble.getBoundingClientRect().width);
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(bubble);
    window.addEventListener("resize", sync);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [variant]);

  const suggestions = useMemo(() => {
    if (!index || query.length === 0) return [];
    return searchIndex(index, value, 10, year);
  }, [index, value, year]);

  const teams = suggestions.filter((s): s is TeamSuggestion => s.type === "team");
  const events = suggestions.filter((s): s is EventSuggestion => s.type === "event");
  const showDropdown = query.length > 0;

  useEffect(() => {
    if (showDropdown && suggestions.length > 0) combobox.selectFirstOption();
  }, [showDropdown, suggestions]);

  function closeSearch() {
    if (blurTimer.current) window.clearTimeout(blurTimer.current);
    inputRef.current?.blur();
    onFocusChange?.(false);
  }

  function go(s: Suggestion) {
    setValue("");
    combobox.closeDropdown();
    closeSearch();
    onNavigate?.();
    navigate(suggestionHref(s));
  }

  function handleSubmit() {
    if (!query) return;
    if (/^\d+$/.test(query)) {
      setValue("");
      combobox.closeDropdown();
      closeSearch();
      onNavigate?.();
      navigate(`/team/${query}`);
      return;
    }
    if (suggestions.length > 0) go(suggestions[0]);
  }

  return (
    <div ref={rootRef} className={`search-bar${variant === "nav" ? " search-bar--nav" : ""}`}>
      <Combobox
        store={combobox}
        position="bottom-start"
        offset={variant === "nav" ? 8 : 6}
        width={variant === "nav" && navWidth ? navWidth : "target"}
        onOptionSubmit={(val) => {
          const match = suggestions.find((s) => suggestionKey(s) === val);
          if (match) go(match);
        }}
      >
        <Combobox.Target>
          <TextInput
            ref={inputRef}
            size={size ?? "sm"}
            radius={variant === "nav" ? "xl" : "md"}
            placeholder="Search teams or events..."
            leftSection={<IconSearch size={16} />}
            value={value}
            onChange={(e) => {
              setValue(e.currentTarget.value);
              combobox.openDropdown();
              combobox.updateSelectedOptionIndex();
            }}
            onFocus={() => {
              if (blurTimer.current) window.clearTimeout(blurTimer.current);
              combobox.openDropdown();
              onFocusChange?.(true);
            }}
            onBlur={() => {
              combobox.closeDropdown();
              blurTimer.current = window.setTimeout(() => onFocusChange?.(false), 150);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleSubmit();
              }
            }}
          />
        </Combobox.Target>
        <Combobox.Dropdown
          hidden={!showDropdown}
          className={`search-dropdown${variant === "nav" ? " search-dropdown--nav" : ""}`}
        >
          {isLoading && !index ? (
            <div className="search-dropdown-status">Loading search…</div>
          ) : suggestions.length === 0 ? (
            <div className="search-dropdown-status">No teams or events match “{query}”.</div>
          ) : (
            <Combobox.Options className="search-dropdown-options">
              {teams.length > 0 ? (
                <Combobox.Group label="Teams">
                  {teams.map((s) => (
                    <Combobox.Option value={suggestionKey(s)} key={suggestionKey(s)}>
                      <TeamOption suggestion={s} query={value} />
                    </Combobox.Option>
                  ))}
                </Combobox.Group>
              ) : null}
              {events.length > 0 ? (
                <Combobox.Group label="Events">
                  {events.map((s) => (
                    <Combobox.Option value={suggestionKey(s)} key={suggestionKey(s)}>
                      <EventOption suggestion={s} query={value} />
                    </Combobox.Option>
                  ))}
                </Combobox.Group>
              ) : null}
            </Combobox.Options>
          )}
          {suggestions.length > 0 ? <div className="search-dropdown-hint">Enter to open</div> : null}
        </Combobox.Dropdown>
      </Combobox>
    </div>
  );
}
