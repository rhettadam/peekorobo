import {
  ActionIcon,
  Avatar,
  Burger,
  Button,
  Collapse,
  Divider,
  Group,
  Menu,
  Select,
  Stack,
  Text,
  UnstyledButton,
  useComputedColorScheme,
  useMantineColorScheme,
} from "@mantine/core";
import {
  IconChevronDown,
  IconLogout,
  IconMoon,
  IconPencil,
  IconStar,
  IconSun,
  IconUser,
} from "@tabler/icons-react";
import { useState, forwardRef, type CSSProperties, type ReactNode } from "react";
import { NavLink, Link, useLocation, useNavigate } from "react-router-dom";
import { SearchBar } from "./SearchBar";
import { BRAND, userAvatar } from "../lib/assets";
import { API_BASE } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { availableYears } from "../lib/constants";
import { useChangeSeasonYear, useSeasonYear } from "../year/YearContext";

const LINKS = [
  { to: "/teams", label: "Teams" },
  { to: "/events", label: "Events" },
  { to: "/map", label: "Map" },
  { to: "/insights", label: "Insights" },
];

const GAME_LINKS = [
  { to: "/games/higher-lower", label: "Higher or Lower" },
  { to: "/games/duel", label: "Duel" },
  { to: "/games/predictor", label: "Match Predictor" },
];

const MOBILE_LINKS = LINKS;

const API_DOCS_URL = `${API_BASE}/docs`;

const NAV_TEXT = "var(--nav-text)";
const NAV_HOVER = "var(--nav-hover)";

const mobileLinkStyle: CSSProperties = {
  textDecoration: "none",
  color: NAV_TEXT,
  padding: "6px 0",
  fontWeight: 500,
  textAlign: "center",
};

const NavMenuTrigger = forwardRef<HTMLButtonElement, { label: string; active: boolean }>(
  function NavMenuTrigger({ label, active, ...others }, ref) {
    return (
      <UnstyledButton
        {...others}
        ref={ref}
        className="nav-link"
        data-active={active || undefined}
      >
        {label}
        <IconChevronDown size={14} />
      </UnstyledButton>
    );
  },
);

function MobileFold({
  label,
  active,
  children,
}: {
  label: string;
  active?: boolean;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(false);
  return (
    <Stack gap={4} align="center" w="100%">
      <UnstyledButton
        onClick={() => setOpened((o) => !o)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          fontWeight: active || opened ? 700 : 500,
          color: active || opened ? NAV_HOVER : NAV_TEXT,
          padding: "6px 0",
        }}
      >
        {label}
        <IconChevronDown
          size={14}
          style={{ transform: opened ? "rotate(180deg)" : undefined, transition: "transform 150ms" }}
        />
      </UnstyledButton>
      <Collapse in={opened}>
        <Stack gap="xs" align="center">
          {children}
        </Stack>
      </Collapse>
    </Stack>
  );
}

function ColorSchemeToggle({
  visibleFrom,
  withLabel = false,
}: {
  visibleFrom?: string;
  withLabel?: boolean;
}) {
  const { setColorScheme } = useMantineColorScheme();
  const computed = useComputedColorScheme("light", { getInitialValueInEffect: true });
  const isDark = computed === "dark";
  const toggle = () => setColorScheme(isDark ? "light" : "dark");

  if (withLabel) {
    return (
      <UnstyledButton
        onClick={toggle}
        aria-label="Toggle color scheme"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          color: NAV_TEXT,
          padding: "6px 0",
          fontWeight: 500,
        }}
      >
        {isDark ? <IconSun size={18} /> : <IconMoon size={18} />}
        {isDark ? "Light mode" : "Dark mode"}
      </UnstyledButton>
    );
  }

  return (
    <ActionIcon
      variant="subtle"
      size="lg"
      radius="xl"
      color="gray"
      aria-label="Toggle color scheme"
      visibleFrom={visibleFrom}
      onClick={toggle}
      className="nav-icon"
    >
      {isDark ? <IconSun size={18} /> : <IconMoon size={18} />}
    </ActionIcon>
  );
}

function YearSelect() {
  const { year } = useSeasonYear();
  const changeYear = useChangeSeasonYear();
  return (
    <Select
      aria-label="Season"
      value={String(year)}
      data={availableYears().map((y) => ({ value: String(y), label: String(y) }))}
      onChange={(val) => val && changeYear(Number(val))}
      allowDeselect={false}
      searchable
      w={92}
      size="sm"
      radius="xl"
      className="nav-year"
      comboboxProps={{ width: 120, position: "bottom-end" }}
    />
  );
}

function UserMenu({ onNavigate }: { onNavigate: () => void }) {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  if (!isAuthenticated || !user) {
    return (
      <Button component={Link} to="/login" size="sm" radius="xl" onClick={onNavigate}>
        Sign in
      </Button>
    );
  }

  return (
    <Menu shadow="md" width={200} position="bottom-end" trigger="click">
      <Menu.Target>
        <ActionIcon variant="subtle" size="lg" radius="xl" aria-label="Account menu">
          <Avatar src={userAvatar(user.avatar_key)} size={30} radius="xl" alt={user.username}>
            {user.username.slice(0, 2).toUpperCase()}
          </Avatar>
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>
          <Text size="xs" truncate>
            {user.username}
          </Text>
        </Menu.Label>
        <Menu.Item
          leftSection={<IconUser size={16} />}
          onClick={() => {
            onNavigate();
            navigate("/user");
          }}
        >
          My Profile
        </Menu.Item>
        <Menu.Item
          leftSection={<IconStar size={16} />}
          onClick={() => {
            onNavigate();
            navigate("/user#profile-favorites");
          }}
        >
          Favorites
        </Menu.Item>
        <Menu.Item
          leftSection={<IconPencil size={16} />}
          onClick={() => {
            onNavigate();
            navigate("/user?edit=1");
          }}
        >
          Edit Profile
        </Menu.Item>
        <Divider />
        <Menu.Item
          color="red"
          leftSection={<IconLogout size={16} />}
          onClick={() => {
            logout();
            onNavigate();
            navigate("/");
          }}
        >
          Logout
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

function MobileAuthLinks({ onNavigate }: { onNavigate: () => void }) {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  if (!isAuthenticated || !user) {
    return (
      <NavLink to="/login" onClick={onNavigate} style={mobileLinkStyle}>
        Sign in
      </NavLink>
    );
  }
  return (
    <MobileFold label="Profile" active={location.pathname.startsWith("/user")}>
      <NavLink to="/user" onClick={onNavigate} style={mobileLinkStyle}>
        My Profile
      </NavLink>
      <NavLink to="/user#profile-favorites" onClick={onNavigate} style={mobileLinkStyle}>
        Favorites
      </NavLink>
      <NavLink to="/user?edit=1" onClick={onNavigate} style={mobileLinkStyle}>
        Edit Profile
      </NavLink>
      <Text
        component="button"
        style={{ ...mobileLinkStyle, background: "none", border: "none", cursor: "pointer" }}
        onClick={() => {
          logout();
          onNavigate();
          navigate("/");
        }}
      >
        Logout
      </Text>
    </MobileFold>
  );
}

interface NavbarProps {
  mobileOpened: boolean;
  onToggleMobile: () => void;
  onNavigate: () => void;
}

export function Navbar({ mobileOpened, onToggleMobile, onNavigate }: NavbarProps) {
  const location = useLocation();
  const miscActive =
    location.pathname.startsWith("/compare") ||
    location.pathname.startsWith("/blogs") ||
    location.pathname.startsWith("/games");
  const [searchOpen, setSearchOpen] = useState(false);

  return (
    <div className={`nav-shell${searchOpen ? " is-search-open" : ""}`}>
      <Group h="100%" justify="space-between" wrap="nowrap" gap="sm">
        <Group gap="sm" wrap="nowrap" className="nav-brand" style={{ minWidth: 0 }}>
          <Link to="/" onClick={onNavigate} className="nav-logo" aria-label="Peekorobo home">
            <img src={BRAND.logo} alt="Peekorobo" />
          </Link>
          <Group gap={2} wrap="nowrap" visibleFrom="md" className="nav-bubble nav-links">
            {LINKS.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                onClick={onNavigate}
                className={({ isActive }) => `nav-link${isActive ? " is-active" : ""}`}
              >
                {link.label}
              </NavLink>
            ))}
            <Menu shadow="md" width={210} position="bottom-start" trigger="click">
              <Menu.Target>
                <NavMenuTrigger label="Misc" active={miscActive} />
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item component={NavLink} to="/compare" onClick={onNavigate}>
                  Compare
                </Menu.Item>
                <Menu.Label>Games</Menu.Label>
                {GAME_LINKS.map((link) => (
                  <Menu.Item key={link.to} component={NavLink} to={link.to} onClick={onNavigate}>
                    {link.label}
                  </Menu.Item>
                ))}
                <Menu.Item component={NavLink} to="/blogs" onClick={onNavigate}>
                  Blogs
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
            <a
              href={API_DOCS_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onNavigate}
              className="nav-link"
            >
              API
            </a>
          </Group>
        </Group>

        <Group gap="sm" wrap="nowrap" className="nav-actions">
          <div className="nav-bubble nav-search">
            <SearchBar
              variant="nav"
              onNavigate={onNavigate}
              onFocusChange={(focused) => {
                setSearchOpen(focused);
                if (focused) onNavigate();
              }}
            />
          </div>
          <div className="nav-bubble nav-year-bubble">
            <YearSelect />
          </div>
          <div className="nav-bubble nav-tools">
            <ColorSchemeToggle visibleFrom="md" />
            <Group visibleFrom="md" wrap="nowrap">
              <UserMenu onNavigate={onNavigate} />
            </Group>
            <Burger opened={mobileOpened} onClick={onToggleMobile} hiddenFrom="md" size="sm" color={NAV_TEXT} />
          </div>
        </Group>
      </Group>

      <Collapse in={mobileOpened} hiddenFrom="md">
        <Stack gap="xs" px="md" py="md" align="center" className="nav-mobile">
          {MOBILE_LINKS.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              onClick={onNavigate}
              style={({ isActive }) => ({
                textDecoration: "none",
                fontWeight: isActive ? 700 : 500,
                color: isActive ? NAV_HOVER : NAV_TEXT,
                padding: "6px 0",
                textAlign: "center",
              })}
            >
              {link.label}
            </NavLink>
          ))}
          <MobileFold label="Misc" active={miscActive}>
            <NavLink
              to="/compare"
              onClick={onNavigate}
              style={({ isActive }) => ({
                ...mobileLinkStyle,
                fontWeight: isActive ? 700 : 500,
                color: isActive ? NAV_HOVER : NAV_TEXT,
              })}
            >
              Compare
            </NavLink>
            {GAME_LINKS.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                onClick={onNavigate}
                style={({ isActive }) => ({
                  ...mobileLinkStyle,
                  fontWeight: isActive ? 700 : 500,
                  color: isActive ? NAV_HOVER : NAV_TEXT,
                })}
              >
                {link.label}
              </NavLink>
            ))}
            <NavLink
              to="/blogs"
              onClick={onNavigate}
              style={({ isActive }) => ({
                ...mobileLinkStyle,
                fontWeight: isActive ? 700 : 500,
                color: isActive ? NAV_HOVER : NAV_TEXT,
              })}
            >
              Blogs
            </NavLink>
          </MobileFold>
          <a
            href={API_DOCS_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onNavigate}
            style={mobileLinkStyle}
          >
            API
          </a>
          <Divider my={4} w="100%" />
          <ColorSchemeToggle withLabel />
          <MobileAuthLinks onNavigate={onNavigate} />
        </Stack>
      </Collapse>
    </div>
  );
}
