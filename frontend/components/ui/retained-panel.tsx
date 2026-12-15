"use client";

import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";

const PanelVisibility = createContext(true);

export function usePanelVisible() {
  return useContext(PanelVisibility);
}

export function RetainedPanel({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  const [visited, setVisited] = useState(active);
  const parentVisible = usePanelVisible();
  if (active && !visited) setVisited(true);
  if (!visited) return null;
  return (
    <PanelVisibility value={active && parentVisible}>
      <div hidden={!active} inert={!active} className="min-w-0 space-y-6">
        {children}
      </div>
    </PanelVisibility>
  );
}
