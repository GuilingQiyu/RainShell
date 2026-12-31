import React, { useState } from "react";
import {
  X,
  Plus,
  FolderPlus,
  Search,
  Settings2,
  Trash2,
  Server,
  Folder,
  AlertTriangle,
  KeyRound,
  Zap,
} from "lucide-react";
import type { AuthMethod, ConnectionFolder, ConnectionProfile, TunnelRule } from "../../types";
import { api } from "../../services/tauriApi";
import { useDialog } from "../DialogProvider";
import { ConnectionEditModal } from "./ConnectionEditModal";
import { useI18n } from "../../i18n";

interface Props {
  open: boolean;
  folders: ConnectionFolder[];
  connections: ConnectionProfile[];
  closeOnConnect: boolean;
  onToggleCloseOnConnect: (val: boolean) => void;
  onClose: () => void;
  onConnect: (profile: ConnectionProfile) => void;
  onSaveConnection: (profile: ConnectionProfile) => Promise<void>;
  onDeleteConnection: (id: string) => Promise<void>;
  onCreateFolder: (name: string) => Promise<void>;
  onDeleteFolder: (id: string) => Promise<void>;
  onOpenSshImport: () => void;
  onOpenQuickConnect: () => void;
}

const emptyProfile = (): ConnectionProfile => ({
  id: "",
  folderId: null,
  name: "",
  host: "",
  port: 22,
  username: "root",
  authMethod: "password",
  password: "",
  privateKeyPath: "",
  privateKeyPassphrase: "",
  remark: "",
  proxy: { enabled: false, proxyType: "socks5", host: "", port: 1080 },
  tunnels: [],
  advanced: {
    charset: "UTF-8",
    startupCommand: "",
    backspaceSequence: "del",
    deleteSequence: "vt220",
    keepaliveIntervalSecs: 30,
    disableMonitor: false,
  },
});

export const ConnectionManagerModal: React.FC<Props> = ({
  open,
  folders,
  connections,
  closeOnConnect,
  onToggleCloseOnConnect,
  onClose,
  onConnect,
  onSaveConnection,
  onDeleteConnection,
  onCreateFolder,
  onDeleteFolder,
  onOpenSshImport,
  onOpenQuickConnect,
}) => {
  const { t } = useI18n();
  const { prompt, confirm } = useDialog();
  const [search, setSearch] = useState("");
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [editing, setEditing] = useState<ConnectionProfile | null>(null);
  const [editTab, setEditTab] = useState<"ssh" | "advanced" | "proxy" | "tunnels">("ssh");
  const [validationMsg, setValidationMsg] = useState<string | null>(null);

  if (!open) return null;

  const filtered = connections.filter((c) => {
    const matchFolder = !selectedFolderId || c.folderId === selectedFolderId;
    const matchQuery =
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.host.toLowerCase().includes(search.toLowerCase()) ||
      c.username.toLowerCase().includes(search.toLowerCase());
    return matchFolder && matchQuery;
  });

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.host.trim()) {
      setValidationMsg(t("connEdit.errHostRequired"));
      return;
    }
    const payload: ConnectionProfile = {
      ...editing,
      name: editing.name.trim() || editing.host.trim(),
    };
    await onSaveConnection(payload);
    setEditing(null);
    setValidationMsg(null);
  };

  const addTunnelRule = () => {
    if (!editing) return;
    const rule: TunnelRule = {
      id: crypto.randomUUID(),
      name: t("connEdit.tunnelRuleDefaultName", { n: editing.tunnels.length + 1 }),
      tunnelType: "local",
      bindHost: "127.0.0.1",
      bindPort: 8080,
      targetHost: "127.0.0.1",
      targetPort: 80,
      enabled: true,
    };
    setEditing({ ...editing, tunnels: [...editing.tunnels, rule] });
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 backdrop-blur-[1px]">
      <div className="flex h-[540px] max-h-[92vh] w-[760px] max-w-[95vw] flex-col overflow-hidden rounded-lg border border-slate-300 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        {/* Title bar */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800">
          <span className="text-sm font-semibold">{t("connManager.title")}</span>
          <button onClick={onClose} className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-700">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                setEditing({ ...emptyProfile(), folderId: selectedFolderId });
                setEditTab("ssh");
                setValidationMsg(null);
              }}
              className="inline-flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-700"
            >
              <Plus className="h-3.5 w-3.5" />
              {t("connManager.newSshBtn")}
            </button>
            <button
              onClick={() => {
                if (closeOnConnect) onClose();
                onOpenQuickConnect();
              }}
              className="inline-flex items-center gap-1 rounded border border-amber-400 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/50"
            >
              <Zap className="h-3.5 w-3.5" />
              {t("connManager.tempConnectBtn")}
            </button>
            <button
              onClick={async () => {
                const name = await prompt({
                  title: t("connManager.newFolderTitle"),
                  label: t("connManager.newFolderLabel"),
                  placeholder: t("connManager.newFolderPlaceholder"),
                });
                if (name?.trim()) onCreateFolder(name.trim());
              }}
              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              {t("connManager.newFolderBtn")}
            </button>
            <button
              onClick={onOpenSshImport}
              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
            >
              <KeyRound className="h-3.5 w-3.5 text-sky-600" />
              {t("connManager.importSshBtn")}
            </button>
          </div>
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("connManager.searchPlaceholder")}
              className="w-full rounded border border-slate-300 bg-white py-1 pl-7 pr-2 text-xs outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
            />
          </div>
        </div>

        {/* List */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Folder filter sidebar */}
          <div className="w-40 shrink-0 overflow-y-auto border-r border-slate-200 bg-slate-50/60 p-2 dark:border-slate-700 dark:bg-slate-800/40">
            <button
              onClick={() => setSelectedFolderId(null)}
              className={`mb-1 flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs ${
                selectedFolderId === null
                  ? "bg-sky-100 font-medium text-sky-700 dark:bg-sky-900/50 dark:text-sky-300"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <span>{t("connManager.allConnections")}</span>
              <span className="text-[10px] text-slate-400">{connections.length}</span>
            </button>
            {folders.map((folder) => (
              <div
                key={folder.id}
                onClick={() => setSelectedFolderId(folder.id)}
                className={`group mb-0.5 flex cursor-pointer items-center justify-between gap-1 rounded px-2 py-1 text-xs ${
                  selectedFolderId === folder.id
                    ? "bg-sky-100 font-medium text-sky-700 dark:bg-sky-900/50 dark:text-sky-300"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  <span className="truncate">{folder.name}</span>
                </span>
                <button
                  title={t("connManager.deleteFolderTitle")}
                  onClick={async (e) => {
                    e.stopPropagation();
                    const ok = await confirm({
                      title: t("connManager.deleteFolderTitle"),
                      message: t("connManager.deleteFolderMsg", { name: folder.name }),
                      confirmText: t("common.delete"),
                      danger: true,
                    });
                    if (ok) {
                      if (selectedFolderId === folder.id) setSelectedFolderId(null);
                      onDeleteFolder(folder.id);
                    }
                  }}
                  className="rounded p-0.5 text-rose-500 opacity-0 hover:bg-rose-100 group-hover:opacity-100 dark:hover:bg-rose-900/40"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-2">
          {filtered.map((conn) => (
            <div
              key={conn.id}
              onDoubleClick={() => {
                onConnect(conn);
                if (closeOnConnect) onClose();
              }}
              className="group grid cursor-pointer grid-cols-12 items-center rounded px-2.5 py-1.5 text-xs hover:bg-sky-50 dark:hover:bg-slate-800"
            >
              <div className="col-span-4 flex items-center gap-2 font-medium">
                <Server className="h-3.5 w-3.5 text-sky-600" />
                <span className="truncate">{conn.name}</span>
              </div>
              <div className="col-span-4 truncate font-mono text-slate-500">{conn.host}</div>
              <div className="col-span-1 font-mono text-slate-500">{conn.port}</div>
              <div className="col-span-2 truncate text-slate-500">{conn.username}</div>
              <div className="col-span-1 flex justify-end gap-1 opacity-0 group-hover:opacity-100">
                <button
                  title={t("common.edit")}
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditing({ ...conn });
                    setEditTab("ssh");
                    setValidationMsg(null);
                  }}
                  className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                </button>
                <button
                  title={t("common.delete")}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteConnection(conn.id);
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

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
          <label className="flex cursor-pointer items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={closeOnConnect}
              onChange={(e) => onToggleCloseOnConnect(e.target.checked)}
            />
            {t("connManager.closeOnConnect")}
          </label>
          <span className="text-slate-400">{t("connManager.doubleClickHint")}</span>
        </div>
      </div>


      {editing && (
        <ConnectionEditModal
          editing={editing}
          folders={folders}
          onChange={setEditing}
          onClose={() => setEditing(null)}
          onSave={onSaveConnection}
        />
      )}
    </div>
  );
};
