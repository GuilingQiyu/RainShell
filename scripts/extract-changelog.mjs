#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

/**
 * Extracts release notes for a given version/tag from Version.md (case-insensitive).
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

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractSection(content, rawVersion) {
  const normalized = (rawVersion || "").replace(/^refs\/tags\//, "").replace(/^v/i, "").trim();
  const lines = content.split(/\r?\n/);

  const headingRegex = normalized
    ? new RegExp(`^##\\s+v?${escapeRegExp(normalized)}(?:\\b|\\s|\\(|$)`, "i")
    : /^##\s+v?\d+\.\d+\.\d+/i;

  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (headingRegex.test(lines[i].trim())) {
      startIdx = i;
      break;
    }
  }

  // Fallback to the first version heading if exact version is missing
  if (startIdx === -1) {
    for (let i = 0; i < lines.length; i++) {
      if (/^##\s+v?\d+\.\d+\.\d+/i.test(lines[i].trim())) {
        startIdx = i;
        break;
      }
    }
  }

  if (startIdx === -1) {
    return content.trim();
  }

  let endIdx = lines.length;
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i].trim())) {
      endIdx = i;
      break;
    }
  }

  const bodyLines = lines.slice(startIdx + 1, endIdx);
  while (bodyLines.length > 0 && (bodyLines[0].trim() === "" || bodyLines[0].trim() === "---")) {
    bodyLines.shift();
  }
  while (
    bodyLines.length > 0 &&
    (bodyLines[bodyLines.length - 1].trim() === "" ||
      bodyLines[bodyLines.length - 1].trim() === "---")
  ) {
    bodyLines.pop();
  }

  const heading = lines[startIdx].trim();
  return `${heading}\n\n${bodyLines.join("\n")}\n`;
}

const [, , rawTag, outputPath] = process.argv;
const versionFile = findVersionFile(process.cwd());
const content = fs.readFileSync(versionFile, "utf8");
const notes = extractSection(content, rawTag);

if (outputPath) {
  fs.writeFileSync(outputPath, notes, "utf8");
} else {
  process.stdout.write(notes);
}
