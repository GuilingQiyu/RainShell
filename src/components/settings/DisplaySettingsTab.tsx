import React from "react";
import type { AppSettings, DisplayItemsConfig } from "../../types";
import { DEFAULT_DISPLAY_ITEMS } from "../../themes/presets";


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

interface Props {
  draft: AppSettings;
  setDraft: React.Dispatch<React.SetStateAction<AppSettings>>;
}

export const DisplaySettingsTab: React.FC<Props> = ({ draft, setDraft }) => {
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

  );
};
