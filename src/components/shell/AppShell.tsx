import type { ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { ClipboardList, Radio, Swords, Settings } from "lucide-react";
import { ErrorBoundary } from "@/components/shell/ErrorBoundary";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";

const NAV_ITEMS = [
  { to: "/", label: "Cheat Sheet", icon: ClipboardList },
  { to: "/live", label: "Live Draft", icon: Radio },
  { to: "/mock", label: "Mock Draft", icon: Swords },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();

  return (
    // shadcn's SidebarProvider defaults to `min-h-svh` (grows taller than the
    // viewport, letting the whole page scroll) -- overridden to a fixed
    // `h-svh` here so SidebarInset's `overflow-auto` div below is the element
    // that actually scrolls, not the document. Without this, that div's
    // height was unbounded, so it never engaged as a scroll container at
    // all: the sticky player-board header (PlayerRow.tsx) silently never
    // stuck to anything, and the sidebar would have scrolled away with the
    // page on a long board.
    <SidebarProvider className="h-svh">
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <div className="flex items-center justify-between">
            <span className="px-2 text-headline-md leading-headline-md font-headline-md group-data-[collapsible=icon]:hidden">
              fantasy-vibe
            </span>
            <SidebarTrigger />
          </div>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
                  <SidebarMenuItem key={to}>
                    <SidebarMenuButton asChild isActive={location.pathname === to} tooltip={label}>
                      <NavLink to={to}>
                        <Icon />
                        <span>{label}</span>
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={location.pathname === "/config"}
                tooltip="Config"
              >
                <NavLink to="/config">
                  <Settings />
                  <span>Config</span>
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          {/* FR1.6 -- FFC attribution, required by their free-use terms. Small
              and unobtrusive by design: it must not compete with nav above it. */}
          <a
            href="https://fantasyfootballcalculator.com/"
            target="_blank"
            rel="noreferrer"
            className="px-2 text-label-sm leading-label-sm tracking-label-sm text-sidebar-foreground/60 hover:text-sidebar-foreground group-data-[collapsible=icon]:hidden"
          >
            ADP data via Fantasy Football Calculator
          </a>
        </SidebarFooter>
      </Sidebar>
      {/*
       * SidebarInset already renders the page's <main> landmark, so the
       * scrollable region below is a <div>, not a second <main> -- and it
       * carries no header bar of its own now that SidebarTrigger lives in
       * the Sidebar's own header above (nothing else ever occupied this
       * bar, so it was pure dead chrome eating vertical space app-wide).
       */}
      <SidebarInset>
        <div className="flex-1 overflow-auto">
          {/*
           * Padding lives on this inner div, not on the scrolling div above.
           * A sticky descendant's `top: 0` is computed against its nearest
           * scrolling ancestor's OWN padding edge -- if that ancestor carried
           * the padding, every sticky header in the app would stick 24px
           * below the true scrollport top, leaving a gap the scrolled-past
           * content remains visible through (padding doesn't clip). Zero
           * padding on the scrolling element means zero gap, full stop --
           * fixes it for every current and future sticky element, not just
           * the player board.
           */}
          <div className="page-padding">
            {/* Keyed by route so navigating away from a broken page clears the
                error rather than a stale boundary state following you around. */}
            <ErrorBoundary key={location.pathname}>{children}</ErrorBoundary>
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
