import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { availableYears, CURRENT_YEAR } from "../lib/constants";

const STORAGE_KEY = "peeko-year";
const DEFAULT_KEY = "peeko-year-default";

function isSeasonYear(year: number): boolean {
  return availableYears().includes(year);
}

function readStoredYear(): number {
  try {
    const storedDefault = Number(localStorage.getItem(DEFAULT_KEY));
    if (storedDefault !== CURRENT_YEAR) {
      localStorage.setItem(DEFAULT_KEY, String(CURRENT_YEAR));
      localStorage.setItem(STORAGE_KEY, String(CURRENT_YEAR));
      return CURRENT_YEAR;
    }
    const stored = Number(localStorage.getItem(STORAGE_KEY));
    if (isSeasonYear(stored)) return stored;
  } catch {
    /* private mode */
  }
  return CURRENT_YEAR;
}

function yearFromLocation(pathname: string, search: string): number | null {
  const team = pathname.match(/^\/team\/\d+\/(\d{4})$/);
  if (team && isSeasonYear(Number(team[1]))) return Number(team[1]);
  const insights = pathname.match(/^\/insights\/(\d{4})$/);
  if (insights && isSeasonYear(Number(insights[1]))) return Number(insights[1]);
  const event = pathname.match(/^\/(?:event|match)\/(\d{4})/);
  if (event && isSeasonYear(Number(event[1]))) return Number(event[1]);
  const query = Number(new URLSearchParams(search).get("year"));
  if (isSeasonYear(query)) return query;
  return null;
}

function routeUsesQueryYear(pathname: string): boolean {
  return (
    pathname === "/teams" ||
    pathname === "/events" ||
    pathname === "/compare" ||
    pathname === "/games/higher-lower" ||
    pathname === "/games/predictor"
  );
}

interface YearContextValue {
  year: number;
  setYear: (year: number) => void;
}

const YearContext = createContext<YearContextValue | null>(null);

export function YearProvider({ children }: { children: ReactNode }) {
  const [year, setYearState] = useState(readStoredYear);
  const location = useLocation();
  const navigate = useNavigate();

  const setYear = useCallback((next: number) => {
    if (!isSeasonYear(next)) return;
    setYearState(next);
    try {
      localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      /* private mode */
    }
  }, []);

  useEffect(() => {
    const fromUrl = yearFromLocation(location.pathname, location.search);
    if (fromUrl && fromUrl !== year) {
      setYear(fromUrl);
      return;
    }
    if (routeUsesQueryYear(location.pathname) && !new URLSearchParams(location.search).get("year")) {
      const next = new URLSearchParams(location.search);
      next.set("year", String(year));
      navigate({ pathname: location.pathname, search: next.toString() }, { replace: true });
    }
  }, [location.pathname, location.search, navigate, setYear, year]);

  const value = useMemo(() => ({ year, setYear }), [year, setYear]);
  return <YearContext.Provider value={value}>{children}</YearContext.Provider>;
}

export function useSeasonYear(): YearContextValue {
  const ctx = useContext(YearContext);
  if (!ctx) throw new Error("useSeasonYear must be used within YearProvider");
  return ctx;
}

/** Change the global season and move the current page onto that year when it has one. */
export function useChangeSeasonYear() {
  const { setYear } = useSeasonYear();
  const location = useLocation();
  const navigate = useNavigate();

  return (next: number) => {
    setYear(next);
    const path = location.pathname;
    if (routeUsesQueryYear(path) || path === "/games/duel") {
      const params = new URLSearchParams(location.search);
      params.set("year", String(next));
      if (path === "/events") {
        params.delete("week");
        params.delete("type");
        params.delete("district");
      }
      if (path === "/games/predictor") params.delete("event");
      navigate({ pathname: path, search: params.toString() });
      return;
    }
    const team = path.match(/^\/team\/(\d+)/);
    if (team && !path.endsWith("/history")) {
      navigate(`/team/${team[1]}/${next}`);
      return;
    }
    if (path === "/insights" || path.startsWith("/insights/")) {
      navigate(`/insights/${next}`);
    }
  };
}
