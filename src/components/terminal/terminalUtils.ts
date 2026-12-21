import type { PaneNode, SplitDirection } from "../../types";

export function parseOsc7Path(data: string): string | null {
  const match = data.match(/^file:\/\/[^/]*(\/.*)$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function parseOscTitlePath(data: string): string | null {
  const m = data.trim().match(/^[^@\s]+@[^:\s]+:\s*(~(?:\/.*)?|\/.*)$/);
  return m ? m[1].trim() : null;
}

export function extractCdTargetFromCommandLine(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  const promptSplit = trimmed.match(/^(?:.*?[$#%>]\s+)(.*)$/);
  const cmdPart = promptSplit ? promptSplit[1].trim() : trimmed;
  const segments = cmdPart.split(/&&|;/);
  let lastCdTarget: string | null = null;
  for (const seg of segments) {
    const s = seg.trim();
    if (s === "cd") {
      lastCdTarget = "~";
      continue;
    }
    const m = s.match(/^cd\s+(?:"([^"]+)"|'([^']+)'|(\S+))$/);
    if (m) {
      lastCdTarget = (m[1] ?? m[2] ?? m[3] ?? "").trim() || "~";
    }
  }
  return lastCdTarget;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(15, 23, 42, ${alpha})`;
}

// --- Pane tree helpers for split-screen terminal tabs ---

export function countPaneLeaves(node: PaneNode): number {
  if (node.type === "leaf") return 1;
  return countPaneLeaves(node.first) + countPaneLeaves(node.second);
}

export function collectPaneSessionIds(node: PaneNode): string[] {
  if (node.type === "leaf") return [node.sessionId];
  return [
    ...collectPaneSessionIds(node.first),
    ...collectPaneSessionIds(node.second),
  ];
}

export function findFirstSessionId(node: PaneNode): string {
  if (node.type === "leaf") return node.sessionId;
  return findFirstSessionId(node.first);
}

export function splitPaneNode(
  root: PaneNode,
  targetSessionId: string,
  newSessionId: string,
  direction: SplitDirection
): PaneNode {
  if (root.type === "leaf") {
    if (root.sessionId === targetSessionId) {
      return {
        type: "split",
        id: crypto.randomUUID(),
        direction,
        ratio: 0.5,
        first: root,
        second: { type: "leaf", sessionId: newSessionId },
      };
    }
    return root;
  }
  return {
    ...root,
    first: splitPaneNode(root.first, targetSessionId, newSessionId, direction),
    second: splitPaneNode(root.second, targetSessionId, newSessionId, direction),
  };
}

export function removeLeafFromNode(
  root: PaneNode,
  sessionId: string
): PaneNode | null {
  if (root.type === "leaf") {
    return root.sessionId === sessionId ? null : root;
  }
  const nextFirst = removeLeafFromNode(root.first, sessionId);
  const nextSecond = removeLeafFromNode(root.second, sessionId);
  if (!nextFirst && !nextSecond) return null;
  if (!nextFirst) return nextSecond;
  if (!nextSecond) return nextFirst;
  return { ...root, first: nextFirst, second: nextSecond };
}

export function updateSplitRatio(
  root: PaneNode,
  splitId: string,
  ratio: number
): PaneNode {
  if (root.type === "leaf") return root;
  const clamped = Math.min(0.85, Math.max(0.15, ratio));
  if (root.id === splitId) {
    return { ...root, ratio: clamped };
  }
  return {
    ...root,
    first: updateSplitRatio(root.first, splitId, clamped),
    second: updateSplitRatio(root.second, splitId, clamped),
  };
}
