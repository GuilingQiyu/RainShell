import React, { useEffect, useState } from "react";
import { Plus, Play, Radio, Folder, Trash2, X, Search } from "lucide-react";
import type { QuickCommand, QuickCommandGroup } from "../types";
import { useDialog } from "./DialogProvider";
import { useI18n } from "../i18n";

interface Props {
  groups: QuickCommandGroup[];
  commands: QuickCommand[];
  onRunCommand: (cmd: string, broadcast: boolean) => void;
  onAddGroup: (name: string) => Promise<void>;
  onDeleteGroup: (id: string) => Promise<void>;
  onAddCommand: (cmd: QuickCommand) => Promise<void>;
  onDeleteCommand: (id: string) => Promise<void>;
}

export const QuickCommandsPanel: React.FC<Props> = ({
  groups,
  commands,
  onRunCommand,
  onAddGroup,
  onDeleteGroup,
  onAddCommand,
  onDeleteCommand,
}) => {
  const { t } = useI18n();
  const { prompt, confirm } = useDialog();
  const [activeGroupId, setActiveGroupId] = useState<string>(groups[0]?.id ?? "");
  const [creatingCmd, setCreatingCmd] = useState(false);
  const [cmdName, setCmdName] = useState("");
  const [cmdBody, setCmdBody] = useState("");
  const [cmdAutoEnter, setCmdAutoEnter] = useState(true);
  const [cmdSearch, setCmdSearch] = useState("");

  useEffect(() => {
    if (groups.length === 0) {
      setActiveGroupId("");
    } else if (!groups.some((g) => g.id === activeGroupId)) {
      setActiveGroupId(groups[0].id);
    }
  }, [groups, activeGroupId]);

  const visible = commands.filter((c) => {
    if (activeGroupId && c.groupId !== activeGroupId) return false;
    const q = cmdSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) || c.command.toLowerCase().includes(q)
    );
  });

  const handleSaveNewCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmdName.trim() || !cmdBody.trim()) return;
    await onAddCommand({
      id: "",
      groupId: activeGroupId || groups[0]?.id || "",
      name: cmdName.trim(),
      command: cmdBody.trim(),
      autoEnter: cmdAutoEnter,
    });
    setCreatingCmd(false);
    setCmdName("");
    setCmdBody("");
    setCmdAutoEnter(true);
  };

  return (
    <div className="flex h-full bg-white text-xs dark:bg-slate-900">
      <div className="w-44 border-r border-slate-200 p-2 dark:border-slate-700">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="font-medium text-slate-500">{t("quickCmd.groupsTitle")}</span>
          <button
            title={t("quickCmd.newGroupTitle")}
            onClick={async () => {
              const name = await prompt({
                title: t("quickCmd.newGroupTitle"),
                label: t("quickCmd.newGroupLabel"),
                placeholder: t("quickCmd.newGroupPlaceholder"),
              });
              if (name?.trim()) onAddGroup(name.trim());
            }}
            className="rounded p-0.5 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
        {groups.map((g) => (
          <div
            key={g.id}
            onClick={() => setActiveGroupId(g.id)}
            className={`group mb-0.5 flex cursor-pointer items-center justify-between gap-1 rounded px-2 py-1 text-left ${
              activeGroupId === g.id
                ? "bg-sky-100 font-medium text-sky-700 dark:bg-sky-900/40 dark:text-sky-300"
                : "hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              <span className="truncate">{g.name}</span>
            </span>
            <button
              title={t("quickCmd.deleteGroupTitle")}
              onClick={async (e) => {
                e.stopPropagation();
                const ok = await confirm({
                  title: t("quickCmd.deleteGroupTitle"),
                  message: t("quickCmd.deleteGroupMsg", { name: g.name }),
                  confirmText: t("common.delete"),
                  danger: true,
                });
                if (ok) onDeleteGroup(g.id);
              }}
              className="rounded p-0.5 text-rose-500 opacity-0 hover:bg-rose-100 group-hover:opacity-100 dark:hover:bg-rose-900/40"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>

      <div className="flex flex-1 flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-1.5 dark:border-slate-700">
          <span className="shrink-0 font-medium text-slate-600 dark:text-slate-300">
            {t("quickCmd.listTitle")}
          </span>
          <div className="relative flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-2 top-1.5 h-3 w-3 text-slate-400" />
            <input
              value={cmdSearch}
              onChange={(e) => setCmdSearch(e.target.value)}
              placeholder={t("quickCmd.searchPlaceholder")}
              className="w-full rounded border border-slate-300 bg-slate-50 py-0.5 pl-6 pr-2 text-[11px] outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
            />
          </div>
          <button
            onClick={() => setCreatingCmd(true)}
            className="inline-flex items-center gap-1 rounded bg-sky-600 px-2 py-0.5 text-white hover:bg-sky-700"
          >
            <Plus className="h-3 w-3" />
            {t("quickCmd.newCmdBtn")}
          </button>
        </div>
        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
          {visible.map((c) => (
            <div
              key={c.id}
              className="flex items-center justify-between px-3 py-1.5 hover:bg-sky-50 dark:hover:bg-slate-800"
            >
              <div className="min-w-0 pr-3">
                <div className="font-medium">{c.name}</div>
                <div className="truncate font-mono text-[11px] text-slate-500">{c.command}</div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  onClick={() => onRunCommand(c.autoEnter ? `${c.command}\n` : c.command, false)}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 hover:bg-white dark:border-slate-600"
                >
                  <Play className="h-3 w-3 text-emerald-600" />
                  {t("quickCmd.runBtn")}
                </button>
                <button
                  title={t("quickCmd.broadcastTooltip")}
                  onClick={() => onRunCommand(c.autoEnter ? `${c.command}\n` : c.command, true)}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 hover:bg-white dark:border-slate-600"
                >
                  <Radio className="h-3 w-3 text-amber-500" />
                  {t("quickCmd.broadcastBtn")}
                </button>
                <button
                  title={t("quickCmd.deleteCmdTitle")}
                  onClick={async () => {
                    const ok = await confirm({
                      title: t("quickCmd.deleteCmdTitle"),
                      message: t("quickCmd.deleteCmdMsg", { name: c.name }),
                      confirmText: t("common.delete"),
                      danger: true,
                    });
                    if (ok) onDeleteCommand(c.id);
                  }}
                  className="rounded p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-900/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {creatingCmd && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
          onMouseDown={() => setCreatingCmd(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800">
              <span className="text-xs font-semibold">{t("quickCmd.modalTitle")}</span>
              <button
                onClick={() => setCreatingCmd(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <form onSubmit={handleSaveNewCommand} className="space-y-3 p-4 text-xs">
              <div>
                <label className="mb-1 block text-slate-600 dark:text-slate-300">{t("quickCmd.nameLabel")}</label>
                <input
                  autoFocus
                  value={cmdName}
                  onChange={(e) => setCmdName(e.target.value)}
                  placeholder={t("quickCmd.namePlaceholder")}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-600 dark:text-slate-300">{t("quickCmd.cmdLabel")}</label>
                <textarea
                  rows={3}
                  value={cmdBody}
                  onChange={(e) => setCmdBody(e.target.value)}
                  placeholder={t("quickCmd.cmdPlaceholder")}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={cmdAutoEnter}
                  onChange={(e) => setCmdAutoEnter(e.target.checked)}
                />
                {t("quickCmd.autoEnterLabel")}
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCreatingCmd(false)}
                  className="rounded-lg border border-slate-300 px-3.5 py-1.5 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-sky-600 px-4 py-1.5 font-medium text-white hover:bg-sky-700"
                >
                  {t("common.save")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
