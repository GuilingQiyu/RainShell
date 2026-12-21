import React from "react";
import type { AppSettings } from "../../types";
import { UI_COLOR_THEMES, UI_FONT_PRESETS } from "../../themes/presets";
import { PanelTop, PanelLeft } from "lucide-react";

interface Props {
  draft: AppSettings;
  setDraft: React.Dispatch<React.SetStateAction<AppSettings>>;
}

export const ThemeSettingsTab: React.FC<Props> = ({ draft, setDraft }) => {
  return (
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

      <section className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-700">
        <h3 className="font-semibold text-slate-700 dark:text-slate-200">标签页布局</h3>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setDraft((prev) => ({ ...prev, tabBarPosition: "top" }))}
            className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 font-medium transition ${
              (draft.tabBarPosition ?? "top") === "top"
                ? "border-sky-600 bg-sky-50 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300"
                : "border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            }`}
          >
            <PanelTop className="h-4 w-4" />
            顶部水平标签栏（默认）
          </button>
          <button
            type="button"
            onClick={() => setDraft((prev) => ({ ...prev, tabBarPosition: "left" }))}
            className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 font-medium transition ${
              draft.tabBarPosition === "left"
                ? "border-sky-600 bg-sky-50 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300"
                : "border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            }`}
          >
            <PanelLeft className="h-4 w-4" />
            左侧垂直标签栏
          </button>
        </div>
      </section>
    </>
  );
};
