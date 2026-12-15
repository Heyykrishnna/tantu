import type { ReactNode } from "react";

import * as Snap from "./snap-icons";

const icons = {
  tasks: Snap.CircleCheck,
  pages: Snap.FileText,
  activity: Snap.Activity,
  settings: Snap.Settings,
  plus: Snap.Plus,
  search: Snap.Search,
  down: Snap.ChevronDown,
  right: Snap.ChevronRight,
  moon: Snap.Moon,
  sun: Snap.SunMoon,
  arrow: Snap.ArrowRight,
  logout: Snap.LogOut,
  shield: Snap.ShieldCheck,
  lock: Snap.Lock,
  clock: Snap.Clock,
  check: Snap.Check,
  calendar: Snap.CalendarDays,
  flag: Snap.Flag,
  file: Snap.Paperclip,
  download: Snap.Download,
  close: Snap.Close,
  mail: Snap.Mail,
  users: Snap.Users,
  refresh: Snap.Refresh,
  trash: Snap.Trash2,
  history: Snap.History,
  folder: Snap.Folder,
  external: Snap.ArrowUpRightLaunch,
  layers: Snap.Layers,
  menu: Snap.Menu,
  capture: Snap.Target,
  zap: Snap.Zap,
  plan: Snap.Calendar,
  kit: Snap.Box,
};

const shapes = {
  operations: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M3 9h18M8 9v11m4-7h5m-5 3h3" />
    </>
  ),
  panel: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M9 4v16" />
    </>
  ),
  circle: <circle cx="12" cy="12" r="8" />,
  promise: (
    <>
      <path d="m9 11 3 3L22 4" />
      <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
    </>
  ),
  dots: (
    <>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </>
  ),
  decision: (
    <>
      <path d="m9 12 2 2 4-4" />
      <path d="M5 7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" />
    </>
  ),
  network: (
    <>
      <circle cx="12" cy="5" r="3" />
      <circle cx="5" cy="19" r="3" />
      <circle cx="19" cy="19" r="3" />
      <path d="M7.5 17 10 7.5m6.5 9.5L14 7.5" />
    </>
  ),
  brain: (
    <>
      <path d="M12 2a4.5 4.5 0 0 0-4.5 4.5c0 .7.16 1.37.45 1.97A4.5 4.5 0 0 0 4.5 13a4.5 4.5 0 0 0 3 4.24V18a3 3 0 0 0 6 0v-.76A4.5 4.5 0 0 0 16.5 13a4.5 4.5 0 0 0-3.45-4.53c.29-.6.45-1.27.45-1.97A4.5 4.5 0 0 0 12 2z" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof shapes | keyof typeof icons;

function isSnapIcon(name: IconName): name is keyof typeof icons {
  return Object.hasOwn(icons, name);
}

export function Icon({
  name,
  className = "size-4.5",
}: {
  name: IconName;
  className?: string;
}) {
  if (isSnapIcon(name)) {
    const Glyph = icons[name];
    return (
      <Glyph
        aria-hidden="true"
        strokeWidth={1.65}
        className={`shrink-0 ${className}`}
      />
    );
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      {shapes[name]}
    </svg>
  );
}
