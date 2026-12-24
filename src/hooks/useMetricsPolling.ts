import { useEffect, useState } from "react";
import type { ServerMetrics } from "../types";
import { api, isTauriEnv } from "../services/tauriApi";

export function useMetricsPolling(
  activeSessionId: string | null,
  isConnected: boolean,
  enabled: boolean,
  intervalMs = 2000
) {
  const [metricsBySession, setMetricsBySession] = useState<Record<string, ServerMetrics>>({});
  const [pingHistory, setPingHistory] = useState<Record<string, number[]>>({});
  const [netHistory, setNetHistory] = useState<
    Record<string, Record<string, { rx: number; tx: number }[]>>
  >({});

  const delayMs = Math.min(10000, Math.max(500, intervalMs || 2000));

  useEffect(() => {
    if (!activeSessionId || !isConnected || !enabled || !isTauriEnv()) {
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = () => {
      if (cancelled) return;
      timer = setTimeout(poll, delayMs);
    };

    const poll = async () => {
      if (cancelled) return;
      if (!document.hidden) {
        try {
          const m = await api.getServerMetrics(activeSessionId);
          if (cancelled) return;
          setMetricsBySession((prev) => ({ ...prev, [activeSessionId]: m }));
          if (m.pingMs != null) {
            setPingHistory((prev) => ({
              ...prev,
              [activeSessionId]: [...(prev[activeSessionId] ?? []), m.pingMs!].slice(-30),
            }));
          }
          setNetHistory((prev) => {
            const prevSession = prev[activeSessionId] ?? {};
            const nextSession: Record<string, { rx: number; tx: number }[]> = {
              ...prevSession,
            };
            for (const nic of m.nics) {
              nextSession[nic.name] = [
                ...(prevSession[nic.name] ?? []),
                { rx: nic.rxBytesPerSec, tx: nic.txBytesPerSec },
              ].slice(-30);
            }
            return { ...prev, [activeSessionId]: nextSession };
          });
        } catch {
          // Ignore transient poll errors
        }
      }
      scheduleNext();
    };

    const onVisibility = () => {
      if (!document.hidden && !cancelled) {
        if (timer) clearTimeout(timer);
        poll();
      }
    };

    poll();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeSessionId, isConnected, enabled, delayMs]);

  return { metricsBySession, pingHistory, netHistory };
}
