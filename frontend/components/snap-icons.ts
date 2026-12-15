import { createLucideIcon } from "lucide-react";

export const Activity = createLucideIcon("snap-activity", [
  ["path", { d: "M 22 12 H 18 L 15 21 L 9 3 L 6 12 H 2", key: "0" }],
]);

export const ArrowRight = createLucideIcon("snap-arrow-right", [
  ["line", { x1: "5", y1: "12", x2: "19", y2: "12", key: "0" }],
  ["path", { d: "M 12 5 L 19 12 L 12 19", key: "1" }],
]);

export const ArrowUpRightLaunch = createLucideIcon(
  "snap-arrow-up-right-launch",
  [
    ["line", { x1: "6.5", y1: "17.5", x2: "17.5", y2: "6.5", key: "0" }],
    ["polyline", { points: "8.5 6.5 17.5 6.5 17.5 15.5", key: "1" }],
  ],
);

export const AudioWaveform = createLucideIcon("snap-audio-waveform", [
  [
    "path",
    {
      d: "M2 13a2 2 0 0 0 2-2V7a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0V4a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0v-4a2 2 0 0 1 2-2",
      key: "0",
    },
  ],
]);

export const Box = createLucideIcon("snap-box", [
  [
    "path",
    {
      d: "M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z",
      key: "0",
    },
  ],
  ["path", { d: "m3.3 7 8.7 5 8.7-5", key: "1" }],
  ["path", { d: "M12 22V12", key: "2" }],
]);

export const BulletList = createLucideIcon("snap-bullet-list", [
  [
    "circle",
    {
      cx: "4.8",
      cy: "6.5",
      r: "1.45",
      fill: "currentColor",
      stroke: "none",
      key: "0",
    },
  ],
  ["line", { x1: "9.2", y1: "6.5", x2: "20", y2: "6.5", key: "1" }],
  [
    "circle",
    {
      cx: "4.8",
      cy: "12",
      r: "1.45",
      fill: "currentColor",
      stroke: "none",
      key: "2",
    },
  ],
  ["line", { x1: "9.2", y1: "12", x2: "20", y2: "12", key: "3" }],
  [
    "circle",
    {
      cx: "4.8",
      cy: "17.5",
      r: "1.45",
      fill: "currentColor",
      stroke: "none",
      key: "4",
    },
  ],
  ["line", { x1: "9.2", y1: "17.5", x2: "20", y2: "17.5", key: "5" }],
]);

export const Calendar = createLucideIcon("snap-calendar", [
  ["line", { x1: "8", y1: "2", x2: "8", y2: "5", key: "0" }],
  ["line", { x1: "16", y1: "2", x2: "16", y2: "5", key: "1" }],
  ["rect", { width: "18", height: "18", x: "3", y: "4", rx: "2", key: "2" }],
  ["line", { x1: "3", y1: "10", x2: "21", y2: "10", key: "3" }],
  [
    "rect",
    {
      x: "7.75",
      y: "13.25",
      width: "3.5",
      height: "3.5",
      rx: "0.75",
      fill: "currentColor",
      stroke: "none",
      key: "4",
    },
  ],
  [
    "circle",
    {
      cx: "15.5",
      cy: "15",
      r: "1.25",
      fill: "currentColor",
      stroke: "none",
      opacity: "0.4",
      key: "5",
    },
  ],
]);

export const CalendarDays = createLucideIcon("snap-calendar-days", [
  ["path", { d: "M8 2v4", key: "0" }],
  ["path", { d: "M16 2v4", key: "1" }],
  ["rect", { width: "18", height: "18", x: "3", y: "4", rx: "2", key: "2" }],
  ["path", { d: "M3 10h18", key: "3" }],
  ["path", { d: "M8 14h.01", key: "4" }],
  ["path", { d: "M12 14h.01", key: "5" }],
  ["path", { d: "M16 14h.01", key: "6" }],
  ["path", { d: "M8 18h.01", key: "7" }],
  ["path", { d: "M12 18h.01", key: "8" }],
  ["path", { d: "M16 18h.01", key: "9" }],
]);

export const Check = createLucideIcon("snap-check", [
  ["path", { d: "M 4 12.5 L 9.5 18 L 20 6", key: "0" }],
]);

export const ChevronDown = createLucideIcon("snap-chevron-down", [
  ["path", { d: "M 6 9 L 12 15 L 18 9", key: "0" }],
]);

export const ChevronRight = createLucideIcon("snap-chevron-right", [
  ["path", { d: "M 9 18 L 15 12 L 9 6", key: "0" }],
]);

export const ChevronsUpDown = createLucideIcon("snap-chevrons-up-down", [
  ["path", { d: "M 7 9 L 12 4 L 17 9", key: "0" }],
  ["path", { d: "M 7 15 L 12 20 L 17 15", key: "1" }],
]);

export const CircleCheck = createLucideIcon("snap-circle-check", [
  ["circle", { cx: "12", cy: "12", r: "10", key: "0" }],
  ["path", { d: "m9 12 2 2 4-4", key: "1" }],
]);

export const Clock = createLucideIcon("snap-clock", [
  ["circle", { cx: "12", cy: "12", r: "10", key: "0" }],
  ["line", { x1: "12", y1: "12", x2: "12", y2: "6", key: "1" }],
  ["line", { x1: "12", y1: "12", x2: "15.5", y2: "14", key: "2" }],
]);

export const Close = createLucideIcon("snap-close", [
  ["line", { x1: "6", y1: "6", x2: "18", y2: "18", key: "0" }],
  ["line", { x1: "6", y1: "18", x2: "18", y2: "6", key: "1" }],
]);

export const Compass = createLucideIcon("snap-compass", [
  ["circle", { cx: "12", cy: "12", r: "10", key: "0" }],
  [
    "polygon",
    {
      points: "16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76",
      key: "1",
    },
  ],
]);

export const Download = createLucideIcon("snap-download", [
  ["path", { d: "M12 17V3", key: "0" }],
  ["path", { d: "m6 11 6 6 6-6", key: "1" }],
  ["path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", key: "2" }],
]);

export const Edit = createLucideIcon("snap-edit", [
  ["path", { d: "M 11 20 H 21", key: "0" }],
  [
    "path",
    { d: "M 17 3 A 2.12 2.12 0 0 1 20 6 L 7 19 L 3 21 L 5 17 Z", key: "1" },
  ],
  ["line", { x1: "14.5", y1: "5.5", x2: "17.5", y2: "8.5", key: "2" }],
]);

export const Eye = createLucideIcon("snap-eye", [
  [
    "path",
    {
      d: "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0",
      key: "0",
    },
  ],
  ["circle", { cx: "12", cy: "12", r: "3", key: "1" }],
]);

export const FileText = createLucideIcon("snap-file-text", [
  [
    "path",
    {
      d: "M 14 2 H 6 A 2 2 0 0 0 4 4 V 20 A 2 2 0 0 0 6 22 H 18 A 2 2 0 0 0 20 20 V 8 Z",
      key: "0",
    },
  ],
  ["path", { d: "M 14 2 V 6 A 2 2 0 0 0 16 8 H 20", key: "1" }],
  ["line", { x1: "8", y1: "9", x2: "10", y2: "9", key: "2" }],
  ["line", { x1: "8", y1: "13", x2: "16", y2: "13", key: "3" }],
  ["line", { x1: "8", y1: "17", x2: "16", y2: "17", key: "4" }],
]);

export const Flag = createLucideIcon("snap-flag", [
  [
    "path",
    {
      d: "M 4 15 C 7.5 13.5 11 16.5 15 15 C 17.5 14 19.5 15 20 15 V 4 C 19.5 4 17.5 3 15 4 C 11 5.5 7.5 2.5 4 4 Z",
      key: "0",
    },
  ],
  ["line", { x1: "11.5", y1: "5.4", x2: "11.5", y2: "13.8", key: "1" }],
  ["line", { x1: "4", y1: "22", x2: "4", y2: "2", key: "2" }],
]);

export const Flame = createLucideIcon("snap-flame", [
  [
    "path",
    {
      d: "M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z",
      key: "0",
    },
  ],
  [
    "path",
    {
      d: "M12 18a2.5 2.5 0 0 0 2.5-2.5c0-1.25-1-2-1.5-3-.5 1-1 1.75-1 3z",
      key: "1",
    },
  ],
]);

export const Folder = createLucideIcon("snap-folder", [
  [
    "path",
    {
      d: "M 4 20 H 20 A 2 2 0 0 0 22 18 V 8 A 2 2 0 0 0 20 6 H 12.07 A 2 2 0 0 1 10.41 5.1 L 9.59 3.9 A 2 2 0 0 0 7.93 3 H 4 A 2 2 0 0 0 2 5 V 18 A 2 2 0 0 0 4 20 Z",
      key: "0",
    },
  ],
]);

export const FolderOpen = createLucideIcon("snap-folder-open", [
  [
    "path",
    {
      d: "m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2",
      key: "0",
    },
  ],
]);

export const History = createLucideIcon("snap-history", [
  [
    "path",
    { d: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", key: "0" },
  ],
  ["path", { d: "M3 3v5h5", key: "1" }],
  ["line", { x1: "12", y1: "12", x2: "12", y2: "7.5", key: "2" }],
  ["line", { x1: "12", y1: "12", x2: "15.4", y2: "13.8", key: "3" }],
  [
    "circle",
    {
      cx: "12",
      cy: "12",
      r: "0.9",
      fill: "currentColor",
      stroke: "none",
      key: "4",
    },
  ],
]);

export const Inbox = createLucideIcon("snap-inbox", [
  [
    "path",
    {
      d: "M 5.45 5.11 L 2 12 v 6 a 2 2 0 0 0 2 2 h 16 a 2 2 0 0 0 2 -2 v -6 l -3.45 -6.89 A 2 2 0 0 0 16.76 4 H 7.24 a 2 2 0 0 0 -1.79 1.11 z",
      key: "0",
    },
  ],
  ["path", { d: "M 2 12 h 6 l 2 3 h 4 l 2 -3 h 6", key: "1" }],
  ["line", { x1: "9.5", y1: "8.5", x2: "14.5", y2: "8.5", key: "2" }],
]);

export const Info = createLucideIcon("snap-info", [
  ["circle", { cx: "12", cy: "12", r: "10", key: "0" }],
  ["line", { x1: "12", y1: "16", x2: "12", y2: "12", key: "1" }],
  [
    "circle",
    {
      cx: "12",
      cy: "8",
      r: "1",
      fill: "currentColor",
      stroke: "none",
      key: "2",
    },
  ],
]);

export const Layers = createLucideIcon("snap-layers", [
  ["polygon", { points: "12 2 2 7 12 12 22 7 12 2", key: "0" }],
  ["polyline", { points: "2 12 12 17 22 12", key: "1" }],
  ["polyline", { points: "2 17 12 22 22 17", key: "2" }],
]);

export const Link = createLucideIcon("snap-link", [
  [
    "path",
    {
      d: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71",
      key: "0",
    },
  ],
  [
    "path",
    {
      d: "M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71",
      key: "1",
    },
  ],
]);

export const ListChecks = createLucideIcon("snap-list-checks", [
  ["path", { d: "M 3 6 L 5 8 L 8 4", key: "0" }],
  ["line", { x1: "12", y1: "6", x2: "21", y2: "6", key: "1" }],
  ["path", { d: "M 3 12 L 5 14 L 8 10", key: "2" }],
  ["line", { x1: "12", y1: "12", x2: "21", y2: "12", key: "3" }],
  ["path", { d: "M 3 18 L 5 20 L 8 16", key: "4" }],
  ["line", { x1: "12", y1: "18", x2: "21", y2: "18", key: "5" }],
]);

export const Lock = createLucideIcon("snap-lock", [
  ["path", { d: "M7 11V7a5 5 0 0 1 10 0v4", key: "0" }],
  [
    "rect",
    { width: "18", height: "11", x: "3", y: "11", rx: "2", ry: "2", key: "1" },
  ],
  [
    "circle",
    {
      cx: "12",
      cy: "16",
      r: "1.2",
      fill: "currentColor",
      stroke: "none",
      key: "2",
    },
  ],
]);

export const LogOut = createLucideIcon("snap-log-out", [
  [
    "path",
    { d: "M 9 21 H 5 A 2 2 0 0 1 3 19 V 5 A 2 2 0 0 1 5 3 H 9", key: "0" },
  ],
  ["line", { x1: "9", y1: "12", x2: "21", y2: "12", key: "1" }],
  ["polyline", { points: "16 17 21 12 16 7", key: "2" }],
]);

export const Mail = createLucideIcon("snap-mail", [
  ["rect", { x: "2", y: "5", width: "20", height: "15", rx: "2", key: "0" }],
  [
    "path",
    {
      d: "M 2.5 6.5 L 10.6 12.2 C 11.4 12.8 12.6 12.8 13.4 12.2 L 21.5 6.5",
      key: "1",
    },
  ],
]);

export const Menu = createLucideIcon("snap-menu", [
  ["line", { x1: "4", x2: "20", y1: "6", y2: "6", key: "0" }],
  ["line", { x1: "4", x2: "20", y1: "12", y2: "12", key: "1" }],
  ["line", { x1: "4", x2: "20", y1: "18", y2: "18", key: "2" }],
]);

export const MessageSquare = createLucideIcon("snap-message-square", [
  [
    "path",
    {
      d: "M 21 14 C 21 15.1 20.1 16 19 16 H 7 L 3 20 V 5 C 3 3.9 3.9 3 5 3 H 19 C 20.1 3 21 3.9 21 5 Z",
      key: "0",
    },
  ],
  ["circle", { cx: "8", cy: "10", r: "1", fill: "currentColor", key: "1" }],
  ["circle", { cx: "12", cy: "10", r: "1", fill: "currentColor", key: "2" }],
  ["circle", { cx: "16", cy: "10", r: "1", fill: "currentColor", key: "3" }],
]);

export const Minus = createLucideIcon("snap-minus", [
  ["line", { x1: "5", y1: "12", x2: "19", y2: "12", key: "0" }],
]);

export const Moon = createLucideIcon("snap-moon", [
  ["path", { d: "M 12 3 A 6 6 0 0 0 21 12 A 9 9 0 1 1 12 3 Z", key: "0" }],
]);

export const Paperclip = createLucideIcon("snap-paperclip", [
  [
    "path",
    {
      d: "M 21.44 11.05 L 12.25 20.24 C 9.91 22.58 6.11 22.58 3.77 20.24 C 1.43 17.9 1.43 14.1 3.77 11.76 L 12.96 2.57 C 14.52 1.01 17.06 1.01 18.62 2.57 C 20.18 4.13 20.18 6.67 18.62 8.23",
      key: "0",
    },
  ],
  [
    "path",
    {
      d: "M 18.62 8.23 L 9.43 17.42 C 8.65 18.2 7.38 18.2 6.6 17.42 C 5.82 16.64 5.82 15.37 6.6 14.59 L 15.08 6.11",
      key: "1",
    },
  ],
]);

export const Plus = createLucideIcon("snap-plus", [
  ["line", { x1: "12", y1: "5", x2: "12", y2: "19", key: "0" }],
  ["line", { x1: "5", y1: "12", x2: "19", y2: "12", key: "1" }],
]);

export const Refresh = createLucideIcon("snap-refresh", [
  ["path", { d: "M 21 12 A 9 9 0 0 0 6 5.3 L 3 8", key: "0" }],
  ["path", { d: "M 3 12 A 9 9 0 0 0 18 18.7 L 21 16", key: "1" }],
  ["polyline", { points: "3 3 3 8 8 8", key: "2" }],
  ["polyline", { points: "21 21 21 16 16 16", key: "3" }],
]);

export const Repeat = createLucideIcon("snap-repeat", [
  ["path", { d: "M 3 11 V 9 A 4 4 0 0 1 7 5 H 21", key: "0" }],
  ["polyline", { points: "17 2 21 5 17 8", key: "1" }],
  ["path", { d: "M 21 13 V 15 A 4 4 0 0 1 17 19 H 3", key: "2" }],
  ["polyline", { points: "7 22 3 19 7 16", key: "3" }],
]);

export const RouteWaypoints = createLucideIcon("snap-route-waypoints", [
  [
    "path",
    {
      d: "M 8.2 18.5 H 14.5 A 3 3 0 0 0 14.5 12.5 H 9.5 A 3 3 0 0 1 9.5 6.5 H 15.8",
      key: "0",
    },
  ],
  ["circle", { cx: "5.8", cy: "18.5", r: "2.4", key: "1" }],
  [
    "circle",
    { cx: "0", cy: "0", r: "2.4", transform: "translate(18.2, 6.5)", key: "2" },
  ],
]);

export const Search = createLucideIcon("snap-search", [
  ["circle", { cx: "11", cy: "11", r: "8", key: "0" }],
  ["path", { d: "m21 21-4.3-4.3", key: "1" }],
]);

export const Settings = createLucideIcon("snap-settings", [
  [
    "path",
    {
      d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z",
      key: "0",
    },
  ],
  ["circle", { cx: "12", cy: "12", r: "3", key: "1" }],
]);

export const ShieldCheck = createLucideIcon("snap-shield-check", [
  [
    "path",
    {
      d: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
      key: "0",
    },
  ],
  ["path", { d: "m9 12 2 2 4-4", key: "1" }],
]);

export const SlidersHorizontal = createLucideIcon("snap-sliders-horizontal", [
  ["line", { x1: "21", y1: "4", x2: "3", y2: "4", opacity: "0.4", key: "0" }],
  ["line", { x1: "14", y1: "2", x2: "14", y2: "6", key: "1" }],
  ["line", { x1: "21", y1: "12", x2: "3", y2: "12", opacity: "0.4", key: "2" }],
  ["line", { x1: "8", y1: "10", x2: "8", y2: "14", key: "3" }],
  ["line", { x1: "21", y1: "20", x2: "3", y2: "20", opacity: "0.4", key: "4" }],
  ["line", { x1: "16", y1: "18", x2: "16", y2: "22", key: "5" }],
]);

export const SunMoon = createLucideIcon("snap-sun-moon", [
  ["circle", { cx: "12", cy: "12", r: "4", key: "0" }],
  ["path", { d: "M12 2v2", key: "1" }],
  ["path", { d: "M12 20v2", key: "2" }],
  ["path", { d: "m4.93 4.93 1.41 1.41", key: "3" }],
  ["path", { d: "m17.66 17.66 1.41 1.41", key: "4" }],
  ["path", { d: "M2 12h2", key: "5" }],
  ["path", { d: "M20 12h2", key: "6" }],
  ["path", { d: "m6.34 17.66-1.41 1.41", key: "7" }],
  ["path", { d: "m19.07 4.93-1.41 1.41", key: "8" }],
]);

export const Table = createLucideIcon("snap-table", [
  ["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2", key: "0" }],
  ["path", { d: "M12 3v18", key: "1" }],
  ["path", { d: "M3 9h18", key: "2" }],
  ["path", { d: "M3 15h18", key: "3" }],
]);

export const Target = createLucideIcon("snap-target", [
  ["circle", { cx: "12", cy: "12", r: "9.5", key: "0" }],
  ["circle", { cx: "12", cy: "12", r: "5.5", key: "1" }],
  [
    "circle",
    {
      cx: "12",
      cy: "12",
      r: "2",
      fill: "currentColor",
      stroke: "none",
      key: "2",
    },
  ],
  ["line", { x1: "12", y1: "1.5", x2: "12", y2: "4", key: "3" }],
  ["line", { x1: "12", y1: "20", x2: "12", y2: "22.5", key: "4" }],
  ["line", { x1: "1.5", y1: "12", x2: "4", y2: "12", key: "5" }],
  ["line", { x1: "20", y1: "12", x2: "22.5", y2: "12", key: "6" }],
]);

export const Terminal = createLucideIcon("snap-terminal", [
  ["polyline", { points: "4 17 10 11 4 5", key: "0" }],
  ["line", { x1: "12", x2: "20", y1: "19", y2: "19", key: "1" }],
]);

export const Trash2 = createLucideIcon("snap-trash-2", [
  ["path", { d: "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6", key: "1" }],
  ["line", { x1: "10", x2: "10", y1: "11", y2: "17", key: "2" }],
  ["line", { x1: "14", x2: "14", y1: "11", y2: "17", key: "3" }],
  ["path", { d: "M3 6h18", key: "4" }],
  ["path", { d: "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2", key: "5" }],
]);

export const Users = createLucideIcon("snap-users", [
  ["path", { d: "M 16 3.13 A 4 4 0 0 1 16 10.88", key: "0" }],
  ["path", { d: "M 23 21 V 19 A 4 4 0 0 0 20 15.13", key: "1" }],
  ["circle", { cx: "9", cy: "7", r: "4", key: "2" }],
  [
    "path",
    {
      d: "M 17 21 V 19 C 17 16.79 15.21 15 13 15 H 5 C 2.79 15 1 16.79 1 19 V 21",
      key: "3",
    },
  ],
]);

export const Zap = createLucideIcon("snap-zap", [
  ["polygon", { points: "13 2 3 14 12 14 11 22 21 10 12 10 13 2", key: "0" }],
]);
