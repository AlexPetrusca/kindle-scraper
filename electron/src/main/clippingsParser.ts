import * as fs from "fs";

export interface ClippingEntry {
  rawTitle: string;
  type: "highlight" | "note" | "bookmark";
  locationStart: number;
  addedOn: string;
  text: string;
}

// e.g. "- Your Highlight on Location 309-309 | Added on Thursday, December 8, 2022 6:59:01 PM"
//      "- Your Note on Location 415 | Added on ..."
//      "- Your Bookmark on page 101 | Location 1155 | Added on ..."
const META_RE = /^-\s*Your (Highlight|Note|Bookmark) on (?:page \d+ \| )?Location (\d+)(?:-\d+)?.*?\|\s*Added on (.+)$/i;

export function parseClippingsFile(filePath: string): ClippingEntry[] {
  const raw = fs.readFileSync(filePath, "utf-8").replace(/^﻿/, "");
  const lines = raw.split(/\r?\n/);

  const entries: ClippingEntry[] = [];
  let stanza: string[] = [];

  const flush = () => {
    if (stanza.length >= 2) {
      const entry = parseStanza(stanza);
      if (entry) entries.push(entry);
    }
    stanza = [];
  };

  for (const line of lines) {
    if (line.trim() === "==========") {
      flush();
    } else {
      stanza.push(line);
    }
  }
  flush();

  return entries;
}

function parseStanza(lines: string[]): ClippingEntry | null {
  const rawTitle = lines[0].replace(/^﻿/, "").trim();
  const meta = lines[1]?.match(META_RE);
  if (!rawTitle || !meta) return null;

  const type = meta[1].toLowerCase() as ClippingEntry["type"];
  const locationStart = Number(meta[2]);
  const addedOn = meta[3].trim();
  const text = lines
    .slice(2)
    .join("\n")
    .trim();

  return { rawTitle, type, locationStart, addedOn, text };
}
