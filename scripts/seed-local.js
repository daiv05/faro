import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { toRow } from "../src/lib/transform.js";

const RAW_DIR = "data/raw";
const OUT_DIR = ".wrangler/seed";
const OUT_FILE = join(OUT_DIR, "seed.sql");

/**
 * Renders a value as an SQL literal.
 *
 * @param {string|number|null} value Column value.
 * @returns {string} SQL literal.
 */
function literal(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return String(value);
  return `'${String(value).replaceAll("'", "''")}'`;
}

/**
 * Reads every request record from the downloaded log files.
 *
 * @returns {import("../src/lib/transform.js").RequestRow[]} Rows ready to insert.
 */
function loadRows() {
  const rows = [];
  for (const day of readdirSync(RAW_DIR).filter((d) => /^\d{8}$/.test(d) && d !== "00010101")) {
    for (const file of readdirSync(join(RAW_DIR, day))) {
      const text = gunzipSync(readFileSync(join(RAW_DIR, day, file))).toString("utf8");
      for (const line of text.split("\n")) {
        if (!line.trim()) continue;
        try {
          const row = toRow(JSON.parse(line));
          if (row) rows.push(row);
        } catch {
          continue;
        }
      }
    }
  }
  return rows;
}

const rows = loadRows();
const columns = Object.keys(rows[0]);
const statements = rows.map(
  (row) => `INSERT OR IGNORE INTO requests (${columns.join(", ")}) VALUES (${columns.map((c) => literal(row[c])).join(", ")});`,
);
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT_FILE, statements.join("\n"));
execFileSync("npx", ["wrangler", "d1", "execute", "DB", "--local", "--file", OUT_FILE], { stdio: "inherit", shell: true });
console.log(`Seeded ${rows.length} rows`);
