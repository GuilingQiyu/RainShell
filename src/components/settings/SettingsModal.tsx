import React, { useEffect, useRef, useState } from "react";
import {
  X,
  Palette,
  Terminal as TerminalIcon,
  LayoutGrid,
  SlidersHorizontal,
  Info,
} from "lucide-react";
import type { AppSettings } from "../../types";
import { api } from "../../services/tauriApi";
import { useI18n, normalizeAppLanguage } from "../../i18n";
import {
  DEFAULT_DISPLAY_ITEMS,
  DEFAULT_TERMINAL_APPEARANCE,
  UI_FONT_PRESETS,
} from "../../themes/presets";
import { ThemeSettingsTab } from "./ThemeSettingsTab";
import { TerminalSettingsTab } from "./TerminalSettingsTab";
import { DisplaySettingsTab } from "./DisplaySettingsTab";
import { BehaviorSettingsTab } from "./BehaviorSettingsTab";
import { AboutSettingsTab } from "./AboutSettingsTab";

interface Props {
  open: boolean;
  settings: AppSettings;
  onSave: (next: AppSettings) => Promise<void> | void;
  onClose: () => void;
}

type SettingsTab = "theme" | "terminal" | "display" | "behavior" | "about";

function buildDraftFromSettings(settings: AppSettings): AppSettings {
  return {
    ...settings,
    language: normalizeAppLanguage(settings.language),
    uiColorTheme: settings.uiColorTheme ?? "ocean",
    uiFontFamily: settings.uiFontFamily ?? UI_FONT_PRESETS[0].value,
    uiFontSize: settings.uiFontSize ?? 13,
    uiScalePct: settings.uiScalePct ?? 100,
    sidebarWidth: settings.sidebarWidth ?? 224,
    bottomPanelHeight: settings.bottomPanelHeight ?? 250,
    followTerminalCwd: settings.followTerminalCwd ?? true,
    sftpViewMode: settings.sftpViewMode ?? "list",
    sftpShowTree: settings.sftpShowTree ?? true,
    sftpTreeWidth: settings.sftpTreeWidth ?? 190,
    tabBarPosition: settings.tabBarPosition ?? "top",
    verticalTabWidth: settings.verticalTabWidth ?? 196,
    metricsRefreshIntervalMs: settings.metricsRefreshIntervalMs ?? 2000,
    displayItems: { ...DEFAULT_DISPLAY_ITEMS, ...(settings.displayItems ?? {}) },
    terminalAppearance: {
      ...DEFAULT_TERMINAL_APPEARANCE,
      ...(settings.terminalAppearance ?? {}),
      customPalette: {
        ...DEFAULT_TERMINAL_APPEARANCE.customPalette,
        ...(settings.terminalAppearance?.customPalette ?? {}),
      },
    },
  };
}

export const SettingsModal: React.FC<Props> = ({ open, settings, onSave, onClose }) => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<SettingsTab>("theme");
  const [draft, setDraft] = useState<AppSettings>(() => buildDraftFromSettings(settings));
  const [previewWallpaper, setPreviewWallpaper] = useState<string | null>(null);
  const [wallpaperError, setWallpaperError] = useState<string | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setDraft(buildDraftFromSettings(settings));
    }
    wasOpenRef.current = open;
  }, [open, settings]);

  const appearance = draft.terminalAppearance ?? DEFAULT_TERMINAL_APPEARANCE;

  useEffect(() => {
    if (!open || appearance.backgroundMode !== "wallpaper" || !appearance.wallpaperPath) {
      setPreviewWallpaper(null);
      setWallpaperError(null);
      return;
    }
    let cancelled = false;
    api
      .loadImageDataUrl(appearance.wallpaperPath)
      .then((url) => {
        if (!cancelled) {
          setPreviewWallpaper(url);
          setWallpaperError(null);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setPreviewWallpaper(null);
          setWallpaperError(String(e));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, appearance.backgroundMode, appearance.wallpaperPath]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
      onMouseDown={onClose}
    >
      <div
        className="flex h-[620px] max-h-[92vh] w-[840px] max-w-[95vw] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800">
          <span className="text-sm font-semibold">{t("settings.title")}</span>
          <button
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <nav className="w-44 shrink-0 border-r border-slate-200 bg-slate-50/70 p-2 text-xs dark:border-slate-700 dark:bg-slate-800/40">
            {[
              { id: "theme", label: t("settings.tabTheme"), icon: Palette },
              { id: "terminal", label: t("settings.tabTerminal"), icon: TerminalIcon },
              { id: "display", label: t("settings.tabDisplay"), icon: LayoutGrid },
              { id: "behavior", label: t("settings.tabBehavior"), icon: SlidersHorizontal },
              { id: "about", label: t("settings.tabAbout"), icon: Info },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id as SettingsTab)}
                  className={`mb-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left transition ${
                    activeTab === item.id
                      ? "bg-sky-600 font-medium text-white shadow-sm"
                      : "text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
            {activeTab === "theme" && (
              <ThemeSettingsTab draft={draft} setDraft={setDraft} />
            )}
            {activeTab === "terminal" && (
              <TerminalSettingsTab
                draft={draft}
                setDraft={setDraft}
                previewWallpaper={previewWallpaper}
                wallpaperError={wallpaperError}
              />
            )}
            {activeTab === "display" && (
              <DisplaySettingsTab draft={draft} setDraft={setDraft} />
            )}
            {activeTab === "behavior" && (
              <BehaviorSettingsTab draft={draft} setDraft={setDraft} />
            )}
            {activeTab === "about" && <AboutSettingsTab />}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-1.5 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-700"
          >
            {activeTab === "about" ? t("common.close") : t("common.cancel")}
          </button>
          <button
            onClick={async () => {
              await onSave(draft);
              onClose();
            }}
            className="rounded-lg bg-sky-600 px-5 py-1.5 font-medium text-white hover:bg-sky-700"
          >
            {t("settings.saveButton")}
          </button>
        </div>
      </div>
    </div>
  );
};
