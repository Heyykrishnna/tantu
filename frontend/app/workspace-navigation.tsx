"use client";

import {
  BookOpen,
  Boxes,
  Handshake,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  type LucideIcon,
} from "lucide-react";
import {
  Activity,
  AudioWaveform as AudioLines,
  CalendarDays,
  Calendar as CalendarRange,
  ChevronDown,
  ChevronsUpDown,
  Compass,
  FileText,
  Folder as FolderClosed,
  Inbox,
  Layers as Layers3,
  ListChecks,
  LogOut,
  Mail,
  Plus,
  Search,
  SlidersHorizontal as Settings2,
  ShieldCheck,
  Terminal as SquareTerminal,
  RouteWaypoints as Waypoints,
  Close as X,
  Zap,
} from "@/components/snap-icons";
import Link from "next/link";
import { useState, type FormEvent, type KeyboardEvent } from "react";
import {
  Brand,
  Button,
  CandyButton,
  Field,
  inputClass,
} from "../components/ui";
import { Select } from "../components/ui/select";
import type { User, Workspace } from "../lib/api";
import type { WorkspaceView } from "../lib/navigation";
import { cn } from "../lib/utils";

interface NavigationProps {
  user: User;
  workspaces: Workspace[];
  workspaceId: string;
  view: WorkspaceView;
  manager: boolean;
  busy: boolean;
  onNavigate: (target: WorkspaceView, workspaceId?: string) => void;
  onCreateWorkspace: (event: FormEvent<HTMLFormElement>) => void;
  onSearch: () => void;
  onLogout: () => void;
  onClose?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

type Destination = [WorkspaceView, string, LucideIcon, managerOnly?: boolean];

const sections: { name: string; links: Destination[] }[] = [
  {
    name: "Workspace",
    links: [
      ["tasks", "Tasks", ListChecks],
      ["projects", "Projects", FolderClosed],
      ["calendar", "Calendar", CalendarDays],
      ["mail", "Mail", Mail],
      ["pages", "Pages", FileText],
      ["capture", "Capture", Inbox],
    ],
  },
  {
    name: "Organize",
    links: [
      ["planning", "Plan My Day", CalendarRange],
      ["promises", "Promises", Handshake],
      ["decisions", "Decisions", Waypoints],
      ["collections", "Collections", Layers3],
      ["meetings", "Meeting Briefs", AudioLines],
      ["graph", "Context Graph", Network],
      ["kits", "Workspace Kits", Boxes],
      ["activity", "Activity", Activity],
    ],
  },
  {
    name: "Manage",
    links: [
      ["settings", "Workspace settings", Settings2],
      ["rules", "Automation Rules", Zap],
      ["discovery", "Future Discovery", Compass],
      ["integrations", "Integrations & APIs", SquareTerminal, true],
      ["enterprise", "Enterprise & Governance", ShieldCheck, true],
      ["operations", "Operations", BookOpen, true],
    ],
  },
];

const iconButton =
  "grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg outline-none hover:bg-zinc-950/5 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-blue-500 motion-safe:active:not-focus-visible:scale-97 lg:size-8 dark:hover:bg-white/5 dark:hover:text-white";

function navigateByKey(event: KeyboardEvent<HTMLElement>) {
  if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>("button, a"),
  );
  const index = items.indexOf(target);
  if (index < 0) return;
  const expanded = target.getAttribute("aria-expanded");
  switch (event.key) {
    case "ArrowDown":
      items[index + 1]?.focus();
      break;
    case "ArrowUp":
      items[index - 1]?.focus();
      break;
    case "Home":
      items[0]?.focus();
      break;
    case "End":
      items.at(-1)?.focus();
      break;
    case "ArrowRight":
      if (expanded === "false") target.click();
      else if (expanded === "true") items[index + 1]?.focus();
      else return;
      break;
    case "ArrowLeft":
      if (expanded === "true") target.click();
      else target.parentElement?.querySelector("button")?.focus();
      break;
    case " ":
      if (!(target instanceof HTMLAnchorElement)) return;
      target.click();
      break;
    default:
      return;
  }
  event.preventDefault();
}

export default function WorkspaceNavigation({
  user,
  workspaces,
  workspaceId,
  view,
  manager,
  busy,
  onNavigate,
  onCreateWorkspace,
  onSearch,
  onLogout,
  onClose,
  collapsed = false,
  onToggleCollapse,
}: NavigationProps) {
  const [folded, setFolded] = useState<string[]>([]);
  const toggleLabel = collapsed ? "Expand sidebar" : "Collapse sidebar";
  const current = workspaces.find((workspace) => workspace.id === workspaceId);
  const row = cn(
    "flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-[13px] outline-none hover:bg-zinc-950/5 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 lg:min-h-9 dark:hover:bg-white/5 dark:hover:text-white",
    collapsed && "min-h-10 justify-center px-0 lg:min-h-10",
  );

  return (
    <div className="flex h-full min-w-0 flex-col bg-zinc-50 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-zinc-600 dark:bg-[#101112] dark:text-zinc-400">
      <div
        className={cn(
          "flex shrink-0 items-center justify-between px-4 py-4",
          collapsed && "flex-col gap-3 px-0 pb-2",
        )}
      >
        <Link
          href="/"
          aria-label="tantu home"
          className="inline-flex items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-blue-500 [&>span:first-child]:rounded-full [&>span:first-child]:border-0 dark:[&>span:first-child]:bg-zinc-800 dark:[&>span:first-child]:text-white"
        >
          <Brand compact={collapsed} />
        </Link>
        {onClose ? (
          <CandyButton
            variant="ghost"
            size="unstyled"
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className={iconButton}
          >
            <X size={18} />
          </CandyButton>
        ) : (
          <CandyButton
            variant="ghost"
            size="unstyled"
            type="button"
            onClick={onToggleCollapse}
            aria-label={toggleLabel}
            title={toggleLabel}
            aria-expanded={!collapsed}
            className={iconButton}
          >
            {collapsed ? (
              <PanelLeftOpen size={17} />
            ) : (
              <PanelLeftClose size={17} />
            )}
          </CandyButton>
        )}
      </div>
      <div className="min-h-0 flex-1 [scrollbar-width:thin] overflow-x-hidden overflow-y-auto overscroll-contain px-3 pb-4">
        <div className="relative" title={current?.name}>
          <Select
            aria-label="Switch workspace"
            value={workspaceId}
            onChange={(event) => onNavigate(view, event.target.value)}
            className={cn(
              "h-11 border-0 bg-zinc-200/60 pr-9 text-[13px] font-medium shadow-none dark:bg-white/6 [&>span>span:last-child]:hidden",
              collapsed && "px-0 [&>span>span:first-child]:sr-only",
            )}
          >
            <option value="" disabled>
              Select workspace
            </option>
            {workspaces.map((space) => (
              <option key={space.id} value={space.id}>
                {space.name}
              </option>
            ))}
          </Select>
          <ChevronsUpDown
            size={16}
            className={cn(
              "pointer-events-none absolute top-1/2 right-3 -translate-y-1/2",
              collapsed && "right-1/2 translate-x-1/2",
            )}
          />
        </div>
        <CandyButton
          variant="ghost"
          size="unstyled"
          type="button"
          onClick={onSearch}
          className={cn(row, "mt-2 text-left")}
          title="Search or jump to…"
        >
          <Search size={17} strokeWidth={1.7} />
          <span className={collapsed ? "sr-only" : "truncate"}>
            Search or jump to…
          </span>
          {!collapsed && (
            <kbd
              aria-hidden="true"
              className="ml-auto text-xs text-zinc-500 dark:text-zinc-400"
            >
              ⌘ K
            </kbd>
          )}
        </CandyButton>
        <nav
          aria-label="Workspace navigation"
          onKeyDown={navigateByKey}
          className="mt-3 divide-y divide-line"
        >
          {sections.map(({ name, links }) => {
            const expanded = collapsed || !folded.includes(name);
            return (
              <div key={name} className="space-y-0.5 py-2.5">
                {!collapsed && (
                  <CandyButton
                    variant="ghost"
                    size="unstyled"
                    type="button"
                    aria-expanded={expanded}
                    className="flex min-h-9 w-full cursor-pointer items-center justify-between rounded-lg px-3 text-xs font-medium text-zinc-500 outline-none hover:text-zinc-900 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-inset lg:min-h-8 dark:text-zinc-400 dark:hover:text-white"
                    onClick={() =>
                      setFolded((groups) =>
                        groups.includes(name)
                          ? groups.filter((group) => group !== name)
                          : [...groups, name],
                      )
                    }
                  >
                    {name}
                    <ChevronDown
                      size={13}
                      className={cn(
                        "motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-in-out [[data-reduce-motion=true]_&]:transition-none [button:focus-visible_&]:transition-none",
                        !expanded && "-rotate-90",
                      )}
                    />
                  </CandyButton>
                )}
                {expanded &&
                  links.map(([id, label, Glyph, restricted]) => {
                    if (restricted && !manager) return null;
                    const active = view === id;
                    return (
                      <Link
                        key={id}
                        href={
                          workspaceId ? `/${id}?w=${workspaceId}` : `/${id}`
                        }
                        prefetch={false}
                        onNavigate={(event) => {
                          event.preventDefault();
                          onNavigate(id);
                        }}
                        aria-current={active ? "page" : undefined}
                        title={label}
                        className={cn(
                          row,
                          active &&
                            "bg-zinc-200/70 font-medium text-zinc-950 dark:bg-white/8 dark:text-white",
                        )}
                      >
                        <span className="relative shrink-0">
                          <Glyph size={18} strokeWidth={1.65} />
                          {active && collapsed && (
                            <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-blue-400 ring-2 ring-zinc-200 dark:ring-zinc-800" />
                          )}
                        </span>
                        <span className={collapsed ? "sr-only" : "truncate"}>
                          {label}
                        </span>
                        {active && !collapsed && (
                          <span className="ml-auto size-1.5 shrink-0 rounded-full bg-blue-500 dark:bg-blue-400" />
                        )}
                      </Link>
                    );
                  })}
              </div>
            );
          })}
        </nav>
        <details className="border-t border-line pt-2">
          <summary
            title="New workspace"
            onClick={(event) => {
              if (collapsed) {
                event.preventDefault();
                onToggleCollapse?.();
                event.currentTarget
                  .closest("details")
                  ?.setAttribute("open", "");
              }
            }}
            className={cn(
              row,
              "list-none [&::-webkit-details-marker]:hidden [details[open]>&]:bg-black/5 dark:[details[open]>&]:bg-white/5",
            )}
          >
            <Plus size={17} />
            <span className={collapsed ? "sr-only" : ""}>New workspace</span>
            {!collapsed && (
              <ChevronDown
                size={16}
                className="ms-auto motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-in-out [[data-reduce-motion=true]_&]:transition-none [details[open]_&]:rotate-180 [summary:focus-visible_&]:transition-none"
              />
            )}
          </summary>
          <form
            onSubmit={onCreateWorkspace}
            className={cn("grid gap-2.5 px-2 py-2.5", collapsed && "hidden")}
          >
            <Field label="Workspace name">
              <input
                name="name"
                required
                maxLength={100}
                placeholder="Workspace name"
                className={cn(inputClass, "text-base lg:text-sm")}
              />
            </Field>
            <Button type="submit" size="sm" variant="primary" disabled={busy}>
              Create workspace
            </Button>
          </form>
        </details>
      </div>
      <div
        className={cn(
          "flex shrink-0 items-center gap-2.5 border-t border-line px-4 py-3",
          collapsed && "flex-col px-0",
        )}
      >
        <span
          aria-hidden="true"
          title={user.name}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-indigo-100 text-xs font-semibold text-indigo-800 dark:bg-indigo-400/15 dark:text-indigo-200"
        >
          {Array.from(user.name).slice(0, 2).join("").toUpperCase()}
        </span>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium text-zinc-900 dark:text-zinc-100">
              {user.name}
            </p>
            <p className="truncate text-xs">{user.email}</p>
          </div>
        )}
        <CandyButton
          variant="ghost"
          size="unstyled"
          type="button"
          className={iconButton}
          onClick={onLogout}
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut size={17} strokeWidth={1.7} />
        </CandyButton>
      </div>
    </div>
  );
}
