import React from "react";
import type { AppSettings, DisplayItemsConfig } from "../../types";
import { DEFAULT_DISPLAY_ITEMS } from "../../themes/presets";
import { useI18n, type TranslationKey } from "../../i18n";


const DISPLAY_ITEM_GROUPS: {
  titleKey: TranslationKey;
  items: { key: keyof DisplayItemsConfig; labelKey: TranslationKey; hintKey?: TranslationKey }[];
}[] = [
  {
    titleKey: "settings.display.groupLayout",
    items: [
      { key: "showSidebar", labelKey: "settings.display.showSidebar" },
      { key: "showBottomPanel", labelKey: "settings.display.showBottomPanel" },
      { key: "showCommandBar", labelKey: "settings.display.showCommandBar" },
    ],
  },
  {
    titleKey: "settings.display.groupHostResources",
    items: [
      { key: "showHostInfo", labelKey: "settings.display.showHostInfo" },
      { key: "showUptimeLoad", labelKey: "settings.display.showUptimeLoad" },
      { key: "showCpu", labelKey: "settings.display.showCpu" },
      { key: "showMemory", labelKey: "settings.display.showMemory" },
      { key: "showSwap", labelKey: "settings.display.showSwap" },
      { key: "showGpuUtil", labelKey: "settings.display.showGpuUtil", hintKey: "settings.display.defaultOn" },
      { key: "showGpuVram", labelKey: "settings.display.showGpuVram", hintKey: "settings.display.defaultOff" },
    ],
  },
  {
    titleKey: "settings.display.groupChartsTools",
    items: [
      { key: "showTopProcesses", labelKey: "settings.display.showTopProcesses" },
      { key: "showNetworkChart", labelKey: "settings.display.showNetworkChart" },
      { key: "showLatencyChart", labelKey: "settings.display.showLatencyChart" },
      { key: "showDiagnosticButtons", labelKey: "settings.display.showDiagnosticButtons" },
      { key: "showDisks", labelKey: "settings.display.showDisks" },
    ],
  },
];

interface Props {
  draft: AppSettings;
  setDraft: React.Dispatch<React.SetStateAction<AppSettings>>;
}

export const DisplaySettingsTab: React.FC<Props> = ({ draft, setDraft }) => {
  const { t } = useI18n();
  const displayItems = draft.displayItems ?? DEFAULT_DISPLAY_ITEMS;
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

  return (
              <div className="space-y-4">
                <p className="text-slate-500">
                  {t("settings.display.intro")}
                </p>
                {DISPLAY_ITEM_GROUPS.map((group) => (
                  <section
                    key={group.titleKey}
                    className="rounded-lg border border-slate-200 p-3.5 dark:border-slate-700"
                  >
                    <h3 className="mb-2.5 font-semibold text-slate-700 dark:text-slate-200">
                      {t(group.titleKey)}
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
                          <span>{t(item.labelKey)}</span>
                          {item.hintKey && (
                            <span className="rounded bg-slate-100 px-1 text-[10px] text-slate-400 dark:bg-slate-800">
                              {t(item.hintKey)}
                            </span>
                          )}
                        </label>
                      ))}
                    </div>
                  </section>
                ))}
              </div>

  );
};
