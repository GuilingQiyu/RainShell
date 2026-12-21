import { useEffect, useState, type RefObject } from "react";
import type { AppSettings } from "../types";

export const SIDEBAR_MIN = 190;
export const SIDEBAR_MAX = 420;
export const VTAB_MIN = 150;
export const VTAB_MAX = 320;
export const BOTTOM_MIN = 140;
export const TERMINAL_MIN = 160;

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export type ResizeKind = "sidebar" | "bottom" | "vtab" | null;

export function usePanelResize(
  splitContainerRef: RefObject<HTMLDivElement>,
  settingsRef: RefObject<AppSettings>,
  persistSettings: (next: AppSettings) => Promise<void>,
  verticalTabOffset: number
) {
  const [sidebarWidth, setSidebarWidth] = useState<number>(224);
  const [bottomHeight, setBottomHeight] = useState<number>(250);
  const [verticalTabWidth, setVerticalTabWidth] = useState<number>(196);
  const [resizingKind, setResizingKind] = useState<ResizeKind>(null);

  useEffect(() => {
    if (!resizingKind) return;
    const prevSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";

    let latestSidebar = sidebarWidth;
    let latestBottom = bottomHeight;
    let latestVTab = verticalTabWidth;

    const onMove = (e: MouseEvent) => {
      if (resizingKind === "vtab") {
        latestVTab = clamp(e.clientX, VTAB_MIN, VTAB_MAX);
        setVerticalTabWidth(latestVTab);
      } else if (resizingKind === "sidebar") {
        latestSidebar = clamp(e.clientX - verticalTabOffset, SIDEBAR_MIN, SIDEBAR_MAX);
        setSidebarWidth(latestSidebar);
      } else if (resizingKind === "bottom" && splitContainerRef.current) {
        const rect = splitContainerRef.current.getBoundingClientRect();
        const maxBottom = Math.max(BOTTOM_MIN, rect.height - TERMINAL_MIN);
        latestBottom = clamp(rect.bottom - e.clientY, BOTTOM_MIN, maxBottom);
        setBottomHeight(latestBottom);
      }
    };

    const onUp = () => {
      setResizingKind(null);
      if (!settingsRef.current) return;
      const next: AppSettings = {
        ...settingsRef.current,
        sidebarWidth: Math.round(latestSidebar),
        bottomPanelHeight: Math.round(latestBottom),
        verticalTabWidth: Math.round(latestVTab),
      };
      persistSettings(next).catch(() => {});
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      document.body.style.userSelect = prevSelect;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resizingKind, persistSettings, verticalTabOffset]);

  return {
    sidebarWidth,
    setSidebarWidth,
    bottomHeight,
    setBottomHeight,
    verticalTabWidth,
    setVerticalTabWidth,
    resizingKind,
    setResizingKind,
  };
}
