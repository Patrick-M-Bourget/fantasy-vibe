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
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <span className="px-2 text-headline-md leading-headline-md font-headline-md group-data-[collapsible=icon]:hidden">
            fantasy-vibe
          </span>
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
      <SidebarInset>
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger />
        </header>
        <main className="flex-1 overflow-auto p-6">
          {/* Keyed by route so navigating away from a broken page clears the
              error rather than a stale boundary state following you around. */}
          <ErrorBoundary key={location.pathname}>{children}</ErrorBoundary>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
