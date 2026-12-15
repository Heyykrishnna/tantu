import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ChevronDown } from "../snap-icons";

interface DisclosureProps {
  icon: LucideIcon;
  label: ReactNode;
  children: ReactNode;
  open?: boolean;
  onExpand?: () => void;
}

export function Disclosure({
  icon: Glyph,
  label,
  children,
  open,
  onExpand,
}: DisclosureProps) {
  return (
    <details
      open={open}
      onToggle={
        onExpand &&
        ((event) => {
          if (event.currentTarget.open) onExpand();
        })
      }
      className="min-w-0 rounded-xl border border-line bg-panel text-text open:border-line-strong open:[&>summary]:bg-zinc-950/4 dark:open:[&>summary]:bg-white/5 open:[&>summary>svg:last-child]:rotate-180"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2.5 rounded-[11px] px-3.5 py-2.5 text-start text-[13px] leading-5 font-medium outline-none select-none hover:bg-zinc-950/5 focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-white/5 [&::-webkit-details-marker]:hidden">
        <Glyph
          aria-hidden="true"
          size={17}
          strokeWidth={1.75}
          className="shrink-0 text-zinc-500 dark:text-zinc-400"
        />
        <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
        <ChevronDown
          aria-hidden="true"
          size={17}
          className="shrink-0 text-zinc-500 motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-in-out dark:text-zinc-400 [[data-reduce-motion=true]_&]:transition-none [summary:focus-visible_&]:transition-none"
        />
      </summary>
      <div className="min-w-0 px-3.5 pt-3 pb-4 text-[13px] wrap-anywhere [&>:first-child]:mt-0">
        {children}
      </div>
    </details>
  );
}
