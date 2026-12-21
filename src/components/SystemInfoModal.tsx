import React from "react";
import { X, Server } from "lucide-react";
import type { SystemInfoDetail } from "../types";

interface Props {
  open: boolean;
  info: SystemInfoDetail | null;
  onClose: () => void;
}

export const SystemInfoModal: React.FC<Props> = ({ open, info, onClose }) => {
  if (!open) return null;

  const rows = info
    ? [
        ["主机名", info.hostname],
        ["操作系统", info.osPrettyName],
        ["内核版本", info.kernel],
        ["架构", info.arch],
        ["CPU 型号", `${info.cpuModel} (${info.cpuCores} 核)`],
        ["物理内存", `${(info.memTotalMb / 1024).toFixed(2)} GB`],
        ["交换空间", `${(info.swapTotalMb / 1024).toFixed(2)} GB`],
        ["虚拟化", info.virtualization],
        ["IP 地址", info.ipAddresses.join(", ") || "-"],
        ["运行时长", info.uptimeText],
      ]
    : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35">
      <div className="max-h-[90vh] w-[500px] max-w-[94vw] overflow-y-auto rounded-lg border border-slate-300 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800">
          <span className="flex items-center gap-1.5 text-sm font-semibold">
            <Server className="h-4 w-4 text-sky-600" />
            系统详细信息
          </span>
          <button onClick={onClose} className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="divide-y divide-slate-100 p-4 text-xs dark:divide-slate-800">
          {!info ? (
            <div className="py-8 text-center text-slate-400">正在读取系统信息...</div>
          ) : (
            rows.map(([k, v]) => (
              <div key={k} className="grid grid-cols-12 py-1.5">
                <span className="col-span-3 text-slate-500">{k}</span>
                <span className="col-span-9 break-all font-mono">{v}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
