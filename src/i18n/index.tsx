import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { AppLanguage, Locale } from "../types";
import { zh_CN, type TranslationKey } from "./locales/zh_CN";
import { en_US } from "./locales/en_US";

export type { TranslationKey };

export const LOCALE_MESSAGES: Record<Locale, Record<TranslationKey, string>> = {
  zh_CN,
  en_US,
};

/**
 * Detect the OS / WebView system language.
 * Chinese locales (zh, zh-CN, zh-TW, zh-HK, zh_CN, etc.) map to "zh_CN";
 * all other languages default to "en_US".
 */
export function detectSystemLocale(): Locale {
  const candidates: string[] = [];
  if (typeof navigator !== "undefined") {
    if (Array.isArray(navigator.languages)) {
      candidates.push(...navigator.languages);
    }
    if (navigator.language) {
      candidates.push(navigator.language);
    }
  }
  const primary = candidates.find((lang) => Boolean(lang && lang.trim())) ?? "";
  if (/^zh(?:[-_]|$)/i.test(primary.trim())) {
    return "zh_CN";
  }
  return "en_US";
}

export function normalizeAppLanguage(raw?: string | null): AppLanguage {
  if (raw === "zh_CN" || raw === "en_US" || raw === "system") {
    return raw;
  }
  return "system";
}

export function resolveLocale(language?: AppLanguage | string | null): Locale {
  const normalized = normalizeAppLanguage(language);
  if (normalized === "zh_CN") return "zh_CN";
  if (normalized === "en_US") return "en_US";
  return detectSystemLocale();
}

export function formatMessage(
  template: string,
  params?: Record<string, string | number>
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, key) =>
    key in params ? String(params[key]) : match
  );
}

export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: Record<string, string | number>
): string {
  const dict = LOCALE_MESSAGES[locale] ?? LOCALE_MESSAGES.en_US;
  const template = dict[key] ?? LOCALE_MESSAGES.en_US[key] ?? key;
  return formatMessage(template, params);
}

// Module-level active locale for non-React helpers (e.g. terminalRegistry, tauriApi)
let activeLocale: Locale = detectSystemLocale();

export function getCurrentLocale(): Locale {
  return activeLocale;
}

export function setCurrentLocale(locale: Locale): void {
  activeLocale = locale;
  if (typeof document !== "undefined") {
    document.documentElement.lang = locale === "zh_CN" ? "zh-CN" : "en-US";
  }
}

export function tGlobal(
  key: TranslationKey,
  params?: Record<string, string | number>
): string {
  return translate(activeLocale, key, params);
}

/**
 * Localizes backend-formatted uptime strings (e.g. "2 天 0 小时", "3 小时 15 分钟",
 * "12 分钟", "监控已禁用") according to the active locale.
 */
export function formatLocalizedUptime(
  raw?: string | null,
  locale: Locale = activeLocale
): string {
  if (!raw) return "-";
  const trimmed = raw.trim();
  if (!trimmed) return "-";
  if (trimmed === "监控已禁用") {
    return translate(locale, "monitor.disabled");
  }
  const dh = trimmed.match(/^(\d+)\s*天\s*(\d+)\s*小时$/);
  if (dh) {
    return translate(locale, "monitor.uptimeDaysHours", {
      days: dh[1],
      hours: dh[2],
    });
  }
  const hm = trimmed.match(/^(\d+)\s*小时\s*(\d+)\s*分钟$/);
  if (hm) {
    return translate(locale, "monitor.uptimeHoursMins", {
      hours: hm[1],
      mins: hm[2],
    });
  }
  const m = trimmed.match(/^(\d+)\s*分钟$/);
  if (m) {
    return translate(locale, "monitor.uptimeMins", { mins: m[1] });
  }
  return trimmed;
}

interface I18nContextValue {
  language: AppLanguage;
  locale: Locale;
  setLanguage: (lang: AppLanguage) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{
  initialLanguage?: AppLanguage;
  children: React.ReactNode;
}> = ({ initialLanguage = "system", children }) => {
  const [language, setLanguageState] = useState<AppLanguage>(() =>
    normalizeAppLanguage(initialLanguage)
  );
  const locale = useMemo(() => resolveLocale(language), [language]);

  useEffect(() => {
    setCurrentLocale(locale);
  }, [locale]);

  const setLanguage = useCallback((lang: AppLanguage) => {
    const normalized = normalizeAppLanguage(lang);
    setLanguageState(normalized);
    setCurrentLocale(resolveLocale(normalized));
  }, []);

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale]
  );

  const value = useMemo(
    () => ({ language, locale, setLanguage, t }),
    [language, locale, setLanguage, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used inside I18nProvider");
  }
  return ctx;
}
