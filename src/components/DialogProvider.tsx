import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AlertTriangle, HelpCircle, Pencil, X } from "lucide-react";
import { useI18n } from "../i18n";

export interface PromptOptions {
  title: string;
  label?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmText?: string;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  checkboxLabel?: string;
  checkboxDefaultChecked?: boolean;
}

export interface ConfirmResult {
  confirmed: boolean;
  checked: boolean;
}

interface DialogContextValue {
  prompt: (opts: PromptOptions) => Promise<string | null>;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  confirmWithOption: (opts: ConfirmOptions) => Promise<ConfirmResult>;
}

const DialogContext = createContext<DialogContextValue | null>(null);

export const useDialog = (): DialogContextValue => {
  const ctx = useContext(DialogContext);
  if (!ctx) {
    throw new Error("useDialog must be used inside DialogProvider");
  }
  return ctx;
};

type ActiveDialog =
  | {
      kind: "prompt";
      opts: PromptOptions;
      resolve: (val: string | null) => void;
    }
  | {
      kind: "confirm";
      opts: ConfirmOptions;
      resolve: (res: ConfirmResult) => void;
    };

export const DialogProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useI18n();
  const [dialog, setDialog] = useState<ActiveDialog | null>(null);
  const [inputVal, setInputVal] = useState("");
  const [checked, setChecked] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const prompt = useCallback((opts: PromptOptions) => {
    return new Promise<string | null>((resolve) => {
      setInputVal(opts.defaultValue ?? "");
      setDialog({ kind: "prompt", opts, resolve });
    });
  }, []);

  const confirmWithOption = useCallback((opts: ConfirmOptions) => {
    return new Promise<ConfirmResult>((resolve) => {
      setChecked(Boolean(opts.checkboxDefaultChecked));
      setDialog({ kind: "confirm", opts, resolve });
    });
  }, []);

  const confirm = useCallback(
    async (opts: ConfirmOptions) => {
      const res = await confirmWithOption(opts);
      return res.confirmed;
    },
    [confirmWithOption]
  );

  useEffect(() => {
    if (dialog?.kind === "prompt") {
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
    }
  }, [dialog]);

  const handleClose = useCallback(() => {
    if (!dialog) return;
    if (dialog.kind === "prompt") {
      dialog.resolve(null);
    } else {
      dialog.resolve({ confirmed: false, checked: false });
    }
    setDialog(null);
  }, [dialog]);

  const handleSubmit = useCallback(() => {
    if (!dialog) return;
    if (dialog.kind === "prompt") {
      dialog.resolve(inputVal);
    } else {
      dialog.resolve({ confirmed: true, checked });
    }
    setDialog(null);
  }, [dialog, inputVal, checked]);

  useEffect(() => {
    if (!dialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dialog, handleClose]);

  return (
    <DialogContext.Provider value={{ prompt, confirm, confirmWithOption }}>
      {children}

      {dialog && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
          onMouseDown={handleClose}
        >
          <div
            className="w-full max-w-sm overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/90 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800/90">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                {dialog.kind === "prompt" ? (
                  <Pencil className="h-3.5 w-3.5 text-sky-600" />
                ) : dialog.opts.danger ? (
                  <AlertTriangle className="h-4 w-4 text-rose-500" />
                ) : (
                  <HelpCircle className="h-4 w-4 text-sky-600" />
                )}
                <span>{dialog.opts.title}</span>
              </div>
              <button
                onClick={handleClose}
                className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmit();
              }}
              className="space-y-3 p-4 text-xs"
            >
              {dialog.kind === "prompt" ? (
                <>
                  {dialog.opts.label && (
                    <label className="block text-slate-600 dark:text-slate-300">
                      {dialog.opts.label}
                    </label>
                  )}
                  <input
                    ref={inputRef}
                    value={inputVal}
                    onChange={(e) => setInputVal(e.target.value)}
                    placeholder={dialog.opts.placeholder}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-800 outline-none ring-sky-500/30 transition focus:border-sky-500 focus:ring-2 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                  />
                </>
              ) : (
                <div className="space-y-2.5">
                  <p className="leading-relaxed text-slate-600 dark:text-slate-300">
                    {dialog.opts.message}
                  </p>
                  {dialog.opts.checkboxLabel && (
                    <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => setChecked(e.target.checked)}
                      />
                      <span>{dialog.opts.checkboxLabel}</span>
                    </label>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleClose}
                  className="rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {dialog.kind === "confirm" ? dialog.opts.cancelText ?? t("common.cancel") : t("common.cancel")}
                </button>
                <button
                  type="submit"
                  className={`rounded-lg px-4 py-1.5 text-xs font-medium text-white shadow-sm ${
                    dialog.kind === "confirm" && dialog.opts.danger
                      ? "bg-rose-600 hover:bg-rose-700"
                      : "bg-sky-600 hover:bg-sky-700"
                  }`}
                >
                  {dialog.opts.confirmText ?? t("common.confirm")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </DialogContext.Provider>
  );
};
