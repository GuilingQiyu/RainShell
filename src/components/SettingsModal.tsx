import React, { useEffect, useRef, useState } from "react";
import {
  X,
  Palette,
  Terminal as TerminalIcon,
  LayoutGrid,
  LayoutList,
  SlidersHorizontal,
  Image as ImageIcon,
  FolderOpen,
  RotateCcw,
} from "lucide-react";
import type { AppSettings, DisplayItemsConfig, TerminalColorPalette } from "../types";
import { api } from "../services/tauriApi";
import {
  DEFAULT_DISPLAY_ITEMS,
  DEFAULT_TERMINAL_APPEARANCE,
  QUICK_SOLID_BACKGROUNDS,
  TERMINAL_COLOR_PRESETS,
  TERMINAL_FONT_PRESETS,
  UI_COLOR_THEMES,
  UI_FONT_PRESETS,
  resolveTerminalEffectiveBg,
  resolveTerminalEffectivePalette,
  resolveTerminalPreset,
} from "../themes/presets";

interface Props {
  open: boolean;
  settings: AppSettings;
  onSave: (next: AppSettings) => Promise<void> | void;
  onClose: () => void;
}

type SettingsTab = "theme" | "terminal" | "display" | "behavior";

const DISPLAY_ITEM_GROUPS: {
  title: string;
  items: { key: keyof DisplayItemsConfig; label: string; hint?: string }[];
}[] = [
  {
    title: "布局面板",
    items: [
      { key: "showSidebar", label: "左侧监控边栏" },
      { key: "showBottomPanel", label: "底部文件 / 快捷命令栏" },
      { key: "showCommandBar", label: "终端底部命令输入框" },
    ],
  },
  {
    title: "主机与资源进度条",
    items: [
      { key: "showHostInfo", label: "IP 地址与系统信息按钮" },
      { key: "showUptimeLoad", label: "运行时长与系统负载" },
      { key: "showCpu", label: "CPU 占用率" },
      { key: "showMemory", label: "物理内存占用" },
      { key: "showSwap", label: "Swap 交换空间" },
      { key: "showGpuUtil", label: "显卡 (GPU) 占用率", hint: "默认开启" },
      { key: "showGpuVram", label: "显卡 (GPU) 显存占用率", hint: "默认关闭" },
    ],
  },
  {
    title: "监控图表与快捷工具",
    items: [
      { key: "showTopProcesses", label: "热门进程简表" },
      { key: "showNetworkChart", label: "网卡实时流量图" },
      { key: "showLatencyChart", label: "本机延迟波动图" },
      { key: "showDiagnosticButtons", label: "快捷诊断按钮（进程/网络/路由/测速）" },
      { key: "showDisks", label: "磁盘挂载空间列表" },
    ],
  },
];

const PALETTE_COLOR_FIELDS: { key: keyof TerminalColorPalette; label: string }[] = [
  { key: "foreground", label: "默认文字" },
  { key: "cursor", label: "光标颜色" },
  { key: "selectionBackground", label: "选中背景" },
  { key: "black", label: "黑" },
  { key: "red", label: "红" },
  { key: "green", label: "绿" },
  { key: "yellow", label: "黄" },
  { key: "blue", label: "蓝" },
  { key: "magenta", label: "品红" },
  { key: "cyan", label: "青" },
  { key: "white", label: "白" },
  { key: "brightBlack", label: "亮黑" },
  { key: "brightRed", label: "亮红" },
  { key: "brightGreen", label: "亮绿" },
  { key: "brightYellow", label: "亮黄" },
  { key: "brightBlue", label: "亮蓝" },
  { key: "brightMagenta", label: "亮品红" },
  { key: "brightCyan", label: "亮青" },
  { key: "brightWhite", label: "亮白" },
];

function buildDraftFromSettings(settings: AppSettings): AppSettings {
  return {
    ...settings,
    uiColorTheme: settings.uiColorTheme ?? "ocean",
    uiFontFamily: settings.uiFontFamily ?? UI_FONT_PRESETS[0].value,
    uiFontSize: settings.uiFontSize ?? 13,
    uiScalePct: settings.uiScalePct ?? 100,
    sidebarWidth: settings.sidebarWidth ?? 224,
    bottomPanelHeight: settings.bottomPanelHeight ?? 250,
    followTerminalCwd: settings.followTerminalCwd ?? true,
    sftpViewMode: settings.sftpViewMode ?? "list",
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
  const displayItems = draft.displayItems ?? DEFAULT_DISPLAY_ITEMS;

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

  const updateAppearance = (patch: Partial<typeof appearance>) => {
    setDraft((prev) => ({
      ...prev,
      terminalAppearance: {
        ...DEFAULT_TERMINAL_APPEARANCE,
        ...(prev.terminalAppearance ?? {}),
        ...patch,
      },
    }));
  };

  const updateDisplayItem = (key: keyof DisplayItemsConfig, val: boolean) => {
    setDraft((prev) => ({
      ...prev,
      displayItems: {
        ...DEFAULT_DISPLAY_ITEMS,
        ...(prev.displayItems ?? {}),
        [key]: val,
      },
    }));
  };

  const previewBg = resolveTerminalEffectiveBg(appearance);
  const previewPalette = resolveTerminalEffectivePalette(appearance);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
      onMouseDown={onClose}
    >
      <div
        className="flex h-[600px] max-h-[92vh] w-[820px] max-w-[95vw] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Title bar */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800">
          <span className="text-sm font-semibold">RainShell 设置</span>
          <button
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left Navigation */}
          <nav className="w-44 shrink-0 border-r border-slate-200 bg-slate-50/70 p-2 text-xs dark:border-slate-700 dark:bg-slate-800/40">
            {[
              { id: "theme", label: "外观与主题", icon: Palette },
              { id: "terminal", label: "终端与背景", icon: TerminalIcon },
              { id: "display", label: "界面展示项", icon: LayoutGrid },
              { id: "behavior", label: "行为与传输", icon: SlidersHorizontal },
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

          {/* Right Form Content */}
          <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
            {activeTab === "theme" && (
              <>
                <section className="space-y-2.5">
                  <h3 className="font-semibold text-slate-700 dark:text-slate-200">明暗模式</h3>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: "light", label: "浅色模式" },
                      { id: "dark", label: "深色模式" },
                      { id: "system", label: "跟随系统" },
                    ].map((m) => (
                      <button
                        key={m.id}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            theme: m.id as AppSettings["theme"],
                          }))
                        }
                        className={`rounded-lg border px-3 py-2 text-center font-medium transition ${
                          draft.theme === m.id
                            ? "border-sky-600 bg-sky-50 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300"
                            : "border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </section>

                <section className="space-y-2.5">
                  <h3 className="font-semibold text-slate-700 dark:text-slate-200">
                    颜色主题（每套均含明 / 暗配色）
                  </h3>
                  <div className="grid grid-cols-2 gap-2.5">
                    {UI_COLOR_THEMES.map((t) => {
                      const active = (draft.uiColorTheme ?? "ocean") === t.id;
                      return (
                        <button
                          key={t.id}
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, uiColorTheme: t.id }))
                          }
                          className={`flex items-center gap-3 rounded-lg border p-2.5 text-left transition ${
                            active
                              ? "border-sky-600 bg-sky-50/70 ring-1 ring-sky-500/40 dark:bg-sky-900/30"
                              : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/70"
                          }`}
                        >
                          <div className="flex shrink-0 overflow-hidden rounded-md border border-slate-300 dark:border-slate-600">
                            <span className="h-7 w-4" style={{ backgroundColor: t.lightSwatch }} />
                            <span className="h-7 w-4" style={{ backgroundColor: t.darkSwatch }} />
                            <span className="h-7 w-2.5" style={{ backgroundColor: t.accentSwatch }} />
                          </div>
                          <div className="min-w-0">
                            <div className="font-medium text-slate-800 dark:text-slate-100">
                              {t.name}
                            </div>
                            <div className="truncate text-[11px] text-slate-500">
                              {t.description}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700">
                  <h3 className="font-semibold text-slate-700 dark:text-slate-200">
                    UI 界面缩放、字体与大小
                  </h3>
                  <div className="space-y-2">
                    <div className="grid grid-cols-12 items-center gap-2">
                      <label className="col-span-3 text-slate-500">GUI 界面缩放</label>
                      <input
                        type="range"
                        min={75}
                        max={200}
                        step={5}
                        value={draft.uiScalePct ?? 100}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            uiScalePct: Number(e.target.value),
                          }))
                        }
                        className="col-span-7"
                      />
                      <span className="col-span-2 text-right font-mono">
                        {draft.uiScalePct ?? 100}%
                      </span>
                    </div>
                    <div className="grid grid-cols-12 items-center gap-2">
                      <div className="col-span-3" />
                      <div className="col-span-9 flex flex-wrap gap-1.5">
                        {[80, 90, 100, 110, 125, 150, 175, 200].map((pct) => {
                          const active = (draft.uiScalePct ?? 100) === pct;
                          return (
                            <button
                              key={pct}
                              type="button"
                              onClick={() =>
                                setDraft((prev) => ({ ...prev, uiScalePct: pct }))
                              }
                              className={`rounded border px-2 py-0.5 font-mono text-[11px] transition ${
                                active
                                  ? "border-sky-600 bg-sky-50 font-semibold text-sky-700 dark:bg-sky-900/40 dark:text-sky-300"
                                  : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                              }`}
                            >
                              {pct === 100 ? "100% (默认)" : `${pct}%`}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-12 items-center gap-2">
                    <label className="col-span-3 text-slate-500">预设字体</label>
                    <select
                      value={
                        UI_FONT_PRESETS.some((p) => p.value === draft.uiFontFamily)
                          ? draft.uiFontFamily
                          : "__custom__"
                      }
                      onChange={(e) => {
                        if (e.target.value !== "__custom__") {
                          setDraft((prev) => ({ ...prev, uiFontFamily: e.target.value }));
                        }
                      }}
                      className="col-span-9 rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                    >
                      {UI_FONT_PRESETS.map((p) => (
                        <option key={p.label} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                      <option value="__custom__">自定义字体栈</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-12 items-center gap-2">
                    <label className="col-span-3 text-slate-500">字体栈</label>
                    <input
                      value={draft.uiFontFamily ?? ""}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, uiFontFamily: e.target.value }))
                      }
                      className="col-span-9 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] dark:border-slate-600 dark:bg-slate-800"
                    />
                  </div>
                  <div className="grid grid-cols-12 items-center gap-2">
                    <label className="col-span-3 text-slate-500">界面字号</label>
                    <input
                      type="range"
                      min={11}
                      max={16}
                      value={draft.uiFontSize ?? 13}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, uiFontSize: Number(e.target.value) }))
                      }
                      className="col-span-7"
                    />
                    <span className="col-span-2 text-right font-mono">
                      {draft.uiFontSize ?? 13} px
                    </span>
                  </div>
                </section>
              </>
            )}

            {activeTab === "terminal" && (
              <>
                <section className="space-y-3">
                  <h3 className="font-semibold text-slate-700 dark:text-slate-200">
                    终端字体与字号
                  </h3>
                  <div className="grid grid-cols-12 items-center gap-2">
                    <label className="col-span-3 text-slate-500">等宽字体预设</label>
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
                          {p.label}
                        </option>
                      ))}
                      <option value="__custom__">自定义</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-12 items-center gap-2">
                    <label className="col-span-3 text-slate-500">终端字号</label>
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
                    终端背景（仿 Konsole 配色方案）
                  </h3>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: "preset_solid", label: "预设纯色" },
                      { id: "custom_solid", label: "自定义纯色" },
                      { id: "wallpaper", label: "自定义壁纸" },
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
                      {QUICK_SOLID_BACKGROUNDS.map((bg) => (
                        <button
                          key={bg.color}
                          title={`${bg.label} (${bg.color})`}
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
                          {bg.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {appearance.backgroundMode === "custom_solid" && (
                    <div className="flex items-center gap-3">
                      <label className="text-slate-500">背景颜色</label>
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
                          placeholder="选择本地壁纸图片路径（PNG / JPG / WebP）"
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
                          选择图片
                        </button>
                      </div>
                      {wallpaperError && (
                        <div className="text-[11px] text-rose-500">{wallpaperError}</div>
                      )}
                      <div className="grid grid-cols-12 items-center gap-2">
                        <label className="col-span-3 text-slate-500">遮罩颜色与透明度</label>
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
                        <label className="col-span-3 text-slate-500">背景模糊 / 填充</label>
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
                          <option value="cover">裁剪铺满 (cover)</option>
                          <option value="contain">完整适应 (contain)</option>
                          <option value="fill">拉伸填充 (fill)</option>
                          <option value="repeat">平铺 (repeat)</option>
                        </select>
                      </div>
                    </div>
                  )}
                </section>

                <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-slate-700 dark:text-slate-200">
                      字体颜色方案（16 色 ANSI 调色板）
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
                      自定义字体配色
                    </label>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {TERMINAL_COLOR_PRESETS.map((preset) => {
                      const active =
                        !appearance.useCustomPalette && appearance.colorPresetId === preset.id;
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
                          <div className="mb-1 truncate text-[11px] font-medium">{preset.name}</div>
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
                      {PALETTE_COLOR_FIELDS.map(({ key, label }) => (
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
                            {label}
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
            )}

            {activeTab === "display" && (
              <div className="space-y-4">
                <p className="text-slate-500">
                  勾选需要在主界面中保留的展示模块，取消勾选即可隐藏以获得更简洁的工作区。
                </p>
                {DISPLAY_ITEM_GROUPS.map((group) => (
                  <section
                    key={group.title}
                    className="rounded-lg border border-slate-200 p-3.5 dark:border-slate-700"
                  >
                    <h3 className="mb-2.5 font-semibold text-slate-700 dark:text-slate-200">
                      {group.title}
                    </h3>
                    <div className="grid grid-cols-2 gap-2.5">
                      {group.items.map((item) => (
                        <label
                          key={item.key}
                          className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800/70"
                        >
                          <input
                            type="checkbox"
                            checked={displayItems[item.key]}
                            onChange={(e) => updateDisplayItem(item.key, e.target.checked)}
                          />
                          <span>{item.label}</span>
                          {item.hint && (
                            <span className="rounded bg-slate-100 px-1 text-[10px] text-slate-400 dark:bg-slate-800">
                              {item.hint}
                            </span>
                          )}
                        </label>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}

            {activeTab === "behavior" && (
              <div className="space-y-4">
                <section className="space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-700">
                  <h3 className="font-semibold text-slate-700 dark:text-slate-200">终端与 SFTP 联动</h3>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.followTerminalCwd ?? true}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          followTerminalCwd: e.target.checked,
                        }))
                      }
                    />
                    <span>在终端中执行 `cd` 切换目录时，底部文件栏自动跟随切换（默认开启）</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.closeManagerOnConnect}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          closeManagerOnConnect: e.target.checked,
                        }))
                      }
                    />
                    <span>双击连接主机后自动关闭连接管理器窗口</span>
                  </label>
                  <div className="flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div>
                      <div className="font-medium text-slate-700 dark:text-slate-200">
                        文件列表默认视图
                      </div>
                      <div className="text-[11px] text-slate-500">
                        控制底部 SFTP 文件面板以列表或网格形式展示（默认列表）
                      </div>
                    </div>
                    <div className="inline-flex overflow-hidden rounded-lg border border-slate-300 dark:border-slate-600">
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({ ...prev, sftpViewMode: "list" }))
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1 transition ${
                          (draft.sftpViewMode ?? "list") === "list"
                            ? "bg-sky-600 font-medium text-white"
                            : "bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        }`}
                      >
                        <LayoutList className="h-3.5 w-3.5" />
                        列表视图
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({ ...prev, sftpViewMode: "grid" }))
                        }
                        className={`inline-flex items-center gap-1 border-l border-slate-300 px-2.5 py-1 transition dark:border-slate-600 ${
                          draft.sftpViewMode === "grid"
                            ? "bg-sky-600 font-medium text-white"
                            : "bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        }`}
                      >
                        <LayoutGrid className="h-3.5 w-3.5" />
                        网格视图
                      </button>
                    </div>
                  </div>
                </section>

                <section className="space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-700">
                  <h3 className="font-semibold text-slate-700 dark:text-slate-200">默认下载目录</h3>
                  <div className="flex items-center gap-2">
                    <input
                      value={draft.downloadDir}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, downloadDir: e.target.value }))
                      }
                      className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                    />
                    <button
                      onClick={async () => {
                        const dir = await api.pickDirectory("选择默认下载文件夹");
                        if (dir) setDraft((prev) => ({ ...prev, downloadDir: dir }));
                      }}
                      className="rounded border border-slate-300 px-3 py-1 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
                    >
                      浏览...
                    </button>
                  </div>
                </section>

                <section className="flex items-center justify-between rounded-lg border border-slate-200 p-4 dark:border-slate-700">
                  <div>
                    <div className="font-semibold text-slate-700 dark:text-slate-200">
                      重置边栏与底栏尺寸
                    </div>
                    <div className="text-[11px] text-slate-500">
                      当前左侧边栏 {draft.sidebarWidth ?? 224}px · 底部栏 {draft.bottomPanelHeight ?? 250}px
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        sidebarWidth: 224,
                        bottomPanelHeight: 250,
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    恢复默认
                  </button>
                </section>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-1.5 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-700"
          >
            取消
          </button>
          <button
            onClick={async () => {
              await onSave(draft);
              onClose();
            }}
            className="rounded-lg bg-sky-600 px-5 py-1.5 font-medium text-white hover:bg-sky-700"
          >
            保存设置
          </button>
        </div>
      </div>
    </div>
  );
};
