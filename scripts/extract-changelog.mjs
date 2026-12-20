#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

/**
 * Extracts release notes for a given version/tag from Version.md (case-insensitive),
 * and automatically appends all previous patch releases within the same major.minor series
 * (e.g. for `v0.2.1`, includes `v0.2.1` followed by `v0.2.0`; for `v0.2.0`, includes `v0.2.0`).
 *
 * Usage:
 *   node scripts/extract-changelog.mjs [tag-or-version] [output-file]
 */
function findVersionFile(cwd) {
  const entries = fs.readdirSync(cwd);
  const matched = entries.find((name) => name.toLowerCase() === "version.md");
  if (!matched) {
    throw new Error("Could not find Version.md or version.md in repository root");
  }
  return path.join(cwd, matched);
}

function parseSemver(verStr) {
  const m = String(verStr || "")
    .replace(/^refs\/tags\//, "")
    .replace(/^v/i, "")
    .trim()
    .match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
  if (!m) return null;
  return {
    raw: `${m[1]}.${m[2]}.${m[3]}`,
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
  };
}

function parseAllSections(content) {
  const lines = content.split(/\r?\n/);
  const headingIndices = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const m = trimmed.match(/^##\s+v?(\d+\.\d+\.\d+(?:[-+][^\s)]+)?)(?:\b|\s|\(|$)/i);
    if (m) {
      headingIndices.push({
        lineIdx: i,
        heading: trimmed,
        versionText: m[1],
        semver: parseSemver(m[1]),
      });
    }
  }

  return headingIndices.map((item, idx) => {
    const endIdx =
      idx + 1 < headingIndices.length ? headingIndices[idx + 1].lineIdx : lines.length;
    const bodyLines = lines.slice(item.lineIdx + 1, endIdx);
    while (
      bodyLines.length > 0 &&
      (bodyLines[0].trim() === "" || bodyLines[0].trim() === "---")
    ) {
      bodyLines.shift();
    }
    while (
      bodyLines.length > 0 &&
      (bodyLines[bodyLines.length - 1].trim() === "" ||
        bodyLines[bodyLines.length - 1].trim() === "---")
    ) {
      bodyLines.pop();
    }
    return {
      ...item,
      formatted: `${item.heading}\n\n${bodyLines.join("\n")}`,
    };
  });
}

function extractReleaseNotes(content, rawVersion) {
  const sections = parseAllSections(content);
  if (sections.length === 0) {
    return `${content.trim()}\n`;
  }

  const normalized = String(rawVersion || "")
    .replace(/^refs\/tags\//, "")
    .replace(/^v/i, "")
    .trim();

  let targetIdx = -1;
  if (normalized) {
    targetIdx = sections.findIndex(
      (s) => s.versionText.toLowerCase() === normalized.toLowerCase()
    );
  }
  if (targetIdx === -1) {
    targetIdx = 0;
  }

  const target = sections[targetIdx];
  const targetSemver = target.semver;

  // If the target version follows major.minor.patch, collect the target section plus all
  // earlier patch releases in the same major.minor series (`patch <= targetSemver.patch`).
  if (targetSemver) {
    const matching = sections.filter(
      (s) =>
        s.semver &&
        s.semver.major === targetSemver.major &&
        s.semver.minor === targetSemver.minor &&
        s.semver.patch <= targetSemver.patch
    );
    matching.sort((a, b) => b.semver.patch - a.semver.patch);
    if (matching.length > 0) {
      return `${matching.map((s) => s.formatted).join("\n\n---\n\n")}\n`;
    }
  }

  return `${target.formatted}\n`;
}

const [, , rawTag, outputPath] = process.argv;
const versionFile = findVersionFile(process.cwd());
const content = fs.readFileSync(versionFile, "utf8");
const notes = extractReleaseNotes(content, rawTag);

if (outputPath) {
  fs.writeFileSync(outputPath, notes, "utf8");
} else {
  process.stdout.write(notes);
}
