import React from "react";
import type { AppLanguage, AppSettings } from "../../types";
import { UI_COLOR_THEMES, UI_FONT_PRESETS } from "../../themes/presets";
import { PanelTop, PanelLeft, Languages } from "lucide-react";
import { detectSystemLocale, useI18n, type TranslationKey } from "../../i18n";

interface Props {
  draft: AppSettings;
  setDraft: React.Dispatch<React.SetStateAction<AppSettings>>;
}

const UI_THEME_I18N: Record<string, { name: TranslationKey; desc: TranslationKey }> = {
  ocean: { name: "presets.uiTheme.ocean.name", desc: "presets.uiTheme.ocean.desc" },
  breeze: { name: "presets.uiTheme.breeze.name", desc: "presets.uiTheme.breeze.desc" },
  nord: { name: "presets.uiTheme.nord.name", desc: "presets.uiTheme.nord.desc" },
  emerald: { name: "presets.uiTheme.emerald.name", desc: "presets.uiTheme.emerald.desc" },
  catppuccin: { name: "presets.uiTheme.catppuccin.name", desc: "presets.uiTheme.catppuccin.desc" },
  amber: { name: "presets.uiTheme.amber.name", desc: "presets.uiTheme.amber.desc" },
};

const UI_FONT_I18N: Record<string, TranslationKey> = {
  "系统默认 (跨平台推荐)": "presets.uiFont.system",
  "MiSans / 苹方": "presets.uiFont.misans",
  "微软雅黑 UI": "presets.uiFont.msyh",
};

export const ThemeSettingsTab: React.FC<Props> = ({ draft, setDraft }) => {
  const { t } = useI18n();
  const currentLang: AppLanguage = draft.language ?? "system";
  const detectedLabel =
    detectSystemLocale() === "zh_CN"
      ? t("settings.language.zhCN")
      : t("settings.language.enUS");

  return (
    <>
      <section className="space-y-2.5">
        <h3 className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
          <Languages className="h-3.5 w-3.5 text-sky-600" />
          {t("settings.language.title")}
        </h3>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: "system", label: t("settings.language.system") },
              { id: "zh_CN", label: t("settings.language.zhCN") },
              { id: "en_US", label: t("settings.language.enUS") },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                setDraft((prev) => ({
                  ...prev,
                  language: item.id,
                }))
              }
              className={`rounded-lg border px-3 py-2 text-center font-medium transition ${
                currentLang === item.id
                  ? "border-sky-600 bg-sky-50 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300"
                  : "border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        {currentLang === "system" && (
          <p className="text-[11px] text-slate-500">
            {t("settings.language.systemHint", { detected: detectedLabel })}
          </p>
        )}
      </section>

      <section className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-700">
                  <h3 className="font-semibold text-slate-700 dark:text-slate-200">{t("settings.theme.colorMode")}</h3>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: "light", label: t("settings.theme.light") },
                      { id: "dark", label: t("settings.theme.dark") },
                      { id: "system", label: t("settings.theme.system") },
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
                    {t("settings.theme.colorThemeTitle")}
                  </h3>
                  <div className="grid grid-cols-2 gap-2.5">
                    {UI_COLOR_THEMES.map((themeItem) => {
                      const active = (draft.uiColorTheme ?? "ocean") === themeItem.id;
                      const i18nKeys = UI_THEME_I18N[themeItem.id];
                      return (
                        <button
                          key={themeItem.id}
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, uiColorTheme: themeItem.id }))
                          }
                          className={`flex items-center gap-3 rounded-lg border p-2.5 text-left transition ${
                            active
                              ? "border-sky-600 bg-sky-50/70 ring-1 ring-sky-500/40 dark:bg-sky-900/30"
                              : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/70"
                          }`}
                        >
                          <div className="flex shrink-0 overflow-hidden rounded-md border border-slate-300 dark:border-slate-600">
                            <span className="h-7 w-4" style={{ backgroundColor: themeItem.lightSwatch }} />
                            <span className="h-7 w-4" style={{ backgroundColor: themeItem.darkSwatch }} />
                            <span className="h-7 w-2.5" style={{ backgroundColor: themeItem.accentSwatch }} />
                          </div>
                          <div className="min-w-0">
                            <div className="font-medium text-slate-800 dark:text-slate-100">
                              {i18nKeys ? t(i18nKeys.name) : themeItem.name}
                            </div>
                            <div className="truncate text-[11px] text-slate-500">
                              {i18nKeys ? t(i18nKeys.desc) : themeItem.description}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700">
                  <h3 className="font-semibold text-slate-700 dark:text-slate-200">
                    {t("settings.theme.uiScaleAndFont")}
                  </h3>
                  <div className="space-y-2">
                    <div className="grid grid-cols-12 items-center gap-2">
                      <label className="col-span-3 text-slate-500">{t("settings.theme.guiScale")}</label>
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
                              {pct === 100 ? t("settings.theme.scaleDefault") : `${pct}%`}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-12 items-center gap-2">
                    <label className="col-span-3 text-slate-500">{t("settings.theme.presetFont")}</label>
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
                          {UI_FONT_I18N[p.label] ? t(UI_FONT_I18N[p.label]) : p.label}
                        </option>
                      ))}
                      <option value="__custom__">{t("settings.theme.customFontStack")}</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-12 items-center gap-2">
                    <label className="col-span-3 text-slate-500">{t("settings.theme.fontStack")}</label>
                    <input
                      value={draft.uiFontFamily ?? ""}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, uiFontFamily: e.target.value }))
                      }
                      className="col-span-9 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] dark:border-slate-600 dark:bg-slate-800"
                    />
                  </div>
                  <div className="grid grid-cols-12 items-center gap-2">
                    <label className="col-span-3 text-slate-500">{t("settings.theme.uiFontSize")}</label>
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
        <h3 className="font-semibold text-slate-700 dark:text-slate-200">{t("settings.theme.tabLayout")}</h3>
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
            {t("settings.theme.topHorizontalDefault")}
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
            {t("settings.theme.leftVertical")}
          </button>
        </div>
      </section>
    </>
  );
};
