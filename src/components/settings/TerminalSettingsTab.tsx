import React from "react";
import { Image as ImageIcon, FolderOpen } from "lucide-react";
import type { AppSettings, TerminalAppearanceConfig, TerminalColorPalette } from "../../types";
import { api } from "../../services/tauriApi";
import {
  DEFAULT_TERMINAL_APPEARANCE,
  QUICK_SOLID_BACKGROUNDS,
  TERMINAL_COLOR_PRESETS,
  TERMINAL_FONT_PRESETS,
  resolveTerminalEffectiveBg,
  resolveTerminalEffectivePalette,
  resolveTerminalPreset,
} from "../../themes/presets";
import { useI18n, type TranslationKey } from "../../i18n";


const PALETTE_COLOR_FIELDS: { key: keyof TerminalColorPalette; labelKey: TranslationKey }[] = [
  { key: "foreground", labelKey: "settings.terminal.palette.foreground" },
  { key: "cursor", labelKey: "settings.terminal.palette.cursor" },
  { key: "selectionBackground", labelKey: "settings.terminal.palette.selectionBackground" },
  { key: "black", labelKey: "settings.terminal.palette.black" },
  { key: "red", labelKey: "settings.terminal.palette.red" },
  { key: "green", labelKey: "settings.terminal.palette.green" },
  { key: "yellow", labelKey: "settings.terminal.palette.yellow" },
  { key: "blue", labelKey: "settings.terminal.palette.blue" },
  { key: "magenta", labelKey: "settings.terminal.palette.magenta" },
  { key: "cyan", labelKey: "settings.terminal.palette.cyan" },
  { key: "white", labelKey: "settings.terminal.palette.white" },
  { key: "brightBlack", labelKey: "settings.terminal.palette.brightBlack" },
  { key: "brightRed", labelKey: "settings.terminal.palette.brightRed" },
  { key: "brightGreen", labelKey: "settings.terminal.palette.brightGreen" },
  { key: "brightYellow", labelKey: "settings.terminal.palette.brightYellow" },
  { key: "brightBlue", labelKey: "settings.terminal.palette.brightBlue" },
  { key: "brightMagenta", labelKey: "settings.terminal.palette.brightMagenta" },
  { key: "brightCyan", labelKey: "settings.terminal.palette.brightCyan" },
  { key: "brightWhite", labelKey: "settings.terminal.palette.brightWhite" },
];

const QUICK_BG_I18N: Record<string, TranslationKey> = {
  "#0f172a": "presets.bg.deepSlate",
  "#0a0a0c": "presets.bg.pureBlack",
  "#232629": "presets.bg.breezeDark",
  "#2e3440": "presets.bg.nordNight",
  "#002b36": "presets.bg.solarizedDark",
  "#0d1a14": "presets.bg.emeraldTerminal",
  "#f8fafc": "presets.bg.paperLight",
  "#fdf6e3": "presets.bg.warmPaper",
};

const TERM_PRESET_I18N: Record<string, TranslationKey> = {
  "deep-slate": "presets.termPreset.deepSlate",
  "phosphor-green": "presets.termPreset.phosphor",
  "paper-light": "presets.termPreset.paperLight",
};

interface Props {
  draft: AppSettings;
  setDraft: React.Dispatch<React.SetStateAction<AppSettings>>;
  previewWallpaper: string | null;
  wallpaperError: string | null;
}

export const TerminalSettingsTab: React.FC<Props> = ({
  draft,
  setDraft,
  previewWallpaper,
  wallpaperError,
}) => {
  const { t } = useI18n();
  const appearance = draft.terminalAppearance ?? DEFAULT_TERMINAL_APPEARANCE;
  const updateAppearance = (patch: Partial<TerminalAppearanceConfig>) => {
    setDraft((prev) => ({
      ...prev,
      terminalAppearance: {
        ...DEFAULT_TERMINAL_APPEARANCE,
        ...(prev.terminalAppearance ?? {}),
        ...patch,
      },
    }));
  };
  const previewBg = resolveTerminalEffectiveBg(appearance);
  const previewPalette = resolveTerminalEffectivePalette(appearance);

  return (
    <>
      <section className="space-y-3">
                  <h3 className="font-semibold text-slate-700 dark:text-slate-200">
                    {t("settings.terminal.fontAndSize")}
                  </h3>
                  <div className="grid grid-cols-12 items-center gap-2">
                    <label className="col-span-3 text-slate-500">{t("settings.terminal.monoFontPreset")}</label>
                    <select
                      value={
                        TERMINAL_FONT_PRESETS.some((p) => p.value === draft.terminalFontFamily)
                          ? draft.terminalFontFamily
                          : "__custom__"
                      }
                      onChange={(e) => {
                        if (e.target.value !== "__custom__") {
                          setDraft((prev) => ({
                            ...prev,
                            terminalFontFamily: e.target.value,
                          }));
                        }
                      }}
                      className="col-span-9 rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                    >
                      {TERMINAL_FONT_PRESETS.map((p) => (
                        <option key={p.label} value={p.value}>
                          {p.label === "JetBrains Mono (默认)" ? t("presets.termFont.jetbrains") : p.label}
                        </option>
                      ))}
                      <option value="__custom__">{t("common.custom")}</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-12 items-center gap-2">
                    <label className="col-span-3 text-slate-500">{t("settings.terminal.fontSize")}</label>
                    <input
                      type="range"
                      min={10}
                      max={26}
                      value={draft.terminalFontSize}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          terminalFontSize: Number(e.target.value),
                        }))
                      }
                      className="col-span-7"
                    />
                    <span className="col-span-2 text-right font-mono">
                      {draft.terminalFontSize} px
                    </span>
                  </div>
                </section>

                <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700">
                  <h3 className="font-semibold text-slate-700 dark:text-slate-200">
                    {t("settings.terminal.backgroundTitle")}
                  </h3>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: "preset_solid", label: t("settings.terminal.presetSolid") },
                      { id: "custom_solid", label: t("settings.terminal.customSolid") },
                      { id: "wallpaper", label: t("settings.terminal.wallpaper") },
                    ].map((m) => (
                      <button
                        key={m.id}
                        onClick={() =>
                          updateAppearance({
                            backgroundMode: m.id as typeof appearance.backgroundMode,
                          })
                        }
                        className={`rounded-lg border px-3 py-1.5 font-medium transition ${
                          appearance.backgroundMode === m.id
                            ? "border-sky-600 bg-sky-50 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300"
                            : "border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {appearance.backgroundMode === "preset_solid" && (
                    <div className="flex flex-wrap gap-2">
                      {QUICK_SOLID_BACKGROUNDS.map((bg) => {
                        const bgLabel = QUICK_BG_I18N[bg.color] ? t(QUICK_BG_I18N[bg.color]) : bg.label;
                        return (
                        <button
                          key={bg.color}
                          title={`${bgLabel} (${bg.color})`}
                          onClick={() => {
                            const matched = TERMINAL_COLOR_PRESETS.find(
                              (p) => p.background.toLowerCase() === bg.color.toLowerCase()
                            );
                            if (matched) {
                              updateAppearance({
                                colorPresetId: matched.id,
                                useCustomPalette: false,
                              });
                            } else {
                              updateAppearance({
                                backgroundMode: "custom_solid",
                                customBgColor: bg.color,
                              });
                            }
                          }}
                          className="flex items-center gap-1.5 rounded-md border border-slate-300 px-2 py-1 text-[11px] hover:border-sky-500 dark:border-slate-600"
                        >
                          <span
                            className="h-3.5 w-3.5 rounded-sm border border-black/20"
                            style={{ backgroundColor: bg.color }}
                          />
                          {bgLabel}
                        </button>
                        );
                      })}
                    </div>
                  )}

                  {appearance.backgroundMode === "custom_solid" && (
                    <div className="flex items-center gap-3">
                      <label className="text-slate-500">{t("settings.terminal.bgColor")}</label>
                      <input
                        type="color"
                        value={appearance.customBgColor}
                        onChange={(e) => updateAppearance({ customBgColor: e.target.value })}
                        className="h-7 w-10 cursor-pointer rounded border border-slate-300 bg-transparent"
                      />
                      <input
                        value={appearance.customBgColor}
                        onChange={(e) => updateAppearance({ customBgColor: e.target.value })}
                        className="w-28 rounded border border-slate-300 bg-white px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                      />
                    </div>
                  )}

                  {appearance.backgroundMode === "wallpaper" && (
                    <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40">
                      <div className="flex items-center gap-2">
                        <ImageIcon className="h-4 w-4 shrink-0 text-sky-600" />
                        <input
                          value={appearance.wallpaperPath}
                          onChange={(e) => updateAppearance({ wallpaperPath: e.target.value })}
                          placeholder={t("settings.terminal.wallpaperPlaceholder")}
                          className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] dark:border-slate-600 dark:bg-slate-900"
                        />
                        <button
                          onClick={async () => {
                            const p = await api.pickImageFile();
                            if (p) updateAppearance({ wallpaperPath: p });
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded bg-sky-600 px-2.5 py-1 text-white hover:bg-sky-700"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                          {t("settings.terminal.pickImage")}
                        </button>
                      </div>
                      {wallpaperError && (
                        <div className="text-[11px] text-rose-500">{wallpaperError}</div>
                      )}
                      <div className="grid grid-cols-12 items-center gap-2">
                        <label className="col-span-3 text-slate-500">{t("settings.terminal.overlayColorOpacity")}</label>
                        <input
                          type="color"
                          value={appearance.wallpaperOverlayColor}
                          onChange={(e) =>
                            updateAppearance({ wallpaperOverlayColor: e.target.value })
                          }
                          className="col-span-1 h-6 w-8 cursor-pointer rounded border border-slate-300"
                        />
                        <input
                          type="range"
                          min={0}
                          max={0.95}
                          step={0.05}
                          value={appearance.wallpaperOverlayOpacity}
                          onChange={(e) =>
                            updateAppearance({
                              wallpaperOverlayOpacity: Number(e.target.value),
                            })
                          }
                          className="col-span-6"
                        />
                        <span className="col-span-2 text-right font-mono">
                          {Math.round(appearance.wallpaperOverlayOpacity * 100)}%
                        </span>
                      </div>
                      <div className="grid grid-cols-12 items-center gap-2">
                        <label className="col-span-3 text-slate-500">{t("settings.terminal.blurAndFit")}</label>
                        <input
                          type="range"
                          min={0}
                          max={24}
                          value={appearance.wallpaperBlurPx}
                          onChange={(e) =>
                            updateAppearance({ wallpaperBlurPx: Number(e.target.value) })
                          }
                          className="col-span-4"
                        />
                        <span className="col-span-1 font-mono text-[11px]">
                          {appearance.wallpaperBlurPx}px
                        </span>
                        <select
                          value={appearance.wallpaperFit}
                          onChange={(e) =>
                            updateAppearance({
                              wallpaperFit: e.target.value as typeof appearance.wallpaperFit,
                            })
                          }
                          className="col-span-4 rounded border border-slate-300 bg-white px-2 py-0.5 dark:border-slate-600 dark:bg-slate-900"
                        >
                          <option value="cover">{t("settings.terminal.fitCover")}</option>
                          <option value="contain">{t("settings.terminal.fitContain")}</option>
                          <option value="fill">{t("settings.terminal.fitFill")}</option>
                          <option value="repeat">{t("settings.terminal.fitRepeat")}</option>
                        </select>
                      </div>
                    </div>
                  )}
                </section>

                <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-slate-700 dark:text-slate-200">
                      {t("settings.terminal.paletteTitle")}
                    </h3>
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={appearance.useCustomPalette}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          updateAppearance({
                            useCustomPalette: checked,
                            customPalette: checked
                              ? { ...resolveTerminalPreset(appearance.colorPresetId).palette }
                              : appearance.customPalette,
                          });
                        }}
                      />
                      {t("settings.terminal.customPalette")}
                    </label>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {TERMINAL_COLOR_PRESETS.map((preset) => {
                      const active =
                        !appearance.useCustomPalette && appearance.colorPresetId === preset.id;
                      const presetName = TERM_PRESET_I18N[preset.id]
                        ? t(TERM_PRESET_I18N[preset.id])
                        : preset.name;
                      return (
                        <button
                          key={preset.id}
                          onClick={() =>
                            updateAppearance({
                              colorPresetId: preset.id,
                              useCustomPalette: false,
                            })
                          }
                          className={`rounded-lg border p-2 text-left transition ${
                            active
                              ? "border-sky-600 ring-1 ring-sky-500/40"
                              : "border-slate-200 hover:border-sky-400 dark:border-slate-700"
                          }`}
                          style={{ backgroundColor: preset.background, color: preset.palette.foreground }}
                        >
                          <div className="mb-1 truncate text-[11px] font-medium">{presetName}</div>
                          <div className="flex gap-1">
                            {[
                              preset.palette.red,
                              preset.palette.green,
                              preset.palette.yellow,
                              preset.palette.blue,
                              preset.palette.magenta,
                              preset.palette.cyan,
                            ].map((c, idx) => (
                              <span
                                key={idx}
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: c }}
                              />
                            ))}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {appearance.useCustomPalette && (
                    <div className="grid grid-cols-4 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40">
                      {PALETTE_COLOR_FIELDS.map(({ key, labelKey }) => (
                        <label key={key} className="flex items-center gap-1.5 text-[11px]">
                          <input
                            type="color"
                            value={appearance.customPalette[key]}
                            onChange={(e) =>
                              updateAppearance({
                                customPalette: {
                                  ...appearance.customPalette,
                                  [key]: e.target.value,
                                },
                              })
                            }
                            className="h-5 w-6 cursor-pointer rounded border border-slate-300"
                          />
                          <span className="truncate text-slate-600 dark:text-slate-300">
                            {t(labelKey)}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}

                  {/* Live Preview */}
                  <div
                    className="relative overflow-hidden rounded-lg border border-slate-300 p-3 font-mono leading-relaxed dark:border-slate-600"
                    style={{
                      backgroundColor: previewBg,
                      color: previewPalette.foreground,
                      fontFamily: draft.terminalFontFamily,
                      fontSize: Math.min(draft.terminalFontSize, 16),
                    }}
                  >
                    {appearance.backgroundMode === "wallpaper" && previewWallpaper && (
                      <>
                        <div
                          className="pointer-events-none absolute inset-0 bg-cover bg-center"
                          style={{
                            backgroundImage: `url("${previewWallpaper}")`,
                            filter:
                              appearance.wallpaperBlurPx > 0
                                ? `blur(${appearance.wallpaperBlurPx}px)`
                                : undefined,
                          }}
                        />
                        <div
                          className="pointer-events-none absolute inset-0"
                          style={{
                            backgroundColor: appearance.wallpaperOverlayColor,
                            opacity: appearance.wallpaperOverlayOpacity,
                          }}
                        />
                      </>
                    )}
                    <div className="relative z-10 space-y-0.5">
                      <div>
                        <span style={{ color: previewPalette.green }}>user@rainshell</span>:
                        <span style={{ color: previewPalette.blue }}>~/projects</span>$ ls -la
                      </div>
                      <div>
                        <span style={{ color: previewPalette.cyan }}>drwxr-xr-x</span>{" "}
                        <span style={{ color: previewPalette.yellow }}>src/</span>{" "}
                        <span style={{ color: previewPalette.magenta }}>README.md</span>{" "}
                        <span style={{ color: previewPalette.red }}>error.log</span>{" "}
                        <span
                          className="inline-block h-3.5 w-2 align-middle"
                          style={{ backgroundColor: previewPalette.cursor }}
                        />
                      </div>
                    </div>
                  </div>
                </section>

    </>
  );
};
