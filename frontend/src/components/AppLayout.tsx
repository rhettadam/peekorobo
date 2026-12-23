import { useEffect } from "react";
import { AppShell, Container } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { Outlet, useLocation } from "react-router-dom";
import { Navbar } from "./Navbar";
import { Footer } from "./Footer";
import { ContourBackground } from "./ContourBackground";

export function AppLayout() {
  const [mobileOpened, { toggle: toggleMobile, close: closeMobile }] = useDisclosure(false);
  const location = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [location.pathname]);

  // The map route renders full-bleed (edge-to-edge, no Container/padding, no
  // footer) so it can fill the whole viewport below the navbar. Every other
  // route keeps the contained max-width layout.
  const fullBleed = location.pathname === "/map";

  return (
    <>
      <ContourBackground />
      <AppShell header={{ height: 48 }} padding={fullBleed ? 0 : "md"}>
        <AppShell.Header className="app-header">
          <Navbar mobileOpened={mobileOpened} onToggleMobile={toggleMobile} onNavigate={closeMobile} />
        </AppShell.Header>

        <AppShell.Main>
          {fullBleed ? (
            <Outlet />
          ) : (
            <div className="page-shell">
              <Container
                size="xl"
                px={{ base: "xs", sm: "md" }}
                style={{ flexGrow: 1, display: "flex", flexDirection: "column", width: "100%" }}
              >
                <Outlet />
              </Container>
              <Footer />
            </div>
          )}
        </AppShell.Main>
      </AppShell>
    </>
  );
}
