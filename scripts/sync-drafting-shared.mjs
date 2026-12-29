#!/usr/bin/env node
/**
 * Syncs the single-source-of-truth GPC drafting policy (`shared/gpc-drafting-policy.mjs` + `.d.mts`)
 * into the standalone officer desktop app (`gpc-drafter-web/src/lib/shared/`) so Master Web and
 * Officer Desktop (.exe) always run the exact same legal, style, and PII rules.
 *
 * Usage:
 *   node scripts/sync-drafting-shared.mjs         # sync files
 *   node scripts/sync-drafting-shared.mjs --check # verify hashes match (CI/test gate)
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const checkOnly = process.argv.includes("--check");

const PAIRS = [
  [
    path.join(root, "shared", "gpc-drafting-policy.mjs"),
    path.join(root, "gpc-drafter-web", "src", "lib", "shared", "gpc-drafting-policy.mjs"),
  ],
  [
    path.join(root, "shared", "gpc-drafting-policy.d.mts"),
    path.join(root, "gpc-drafter-web", "src", "lib", "shared", "gpc-drafting-policy.d.mts"),
  ],
];

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

let mismatch = false;
for (const [src, dst] of PAIRS) {
  if (!fs.existsSync(src)) {
    console.error(`Missing source file: ${src}`);
    process.exit(1);
  }
  if (checkOnly) {
    if (!fs.existsSync(dst) || sha256(src) !== sha256(dst)) {
      console.error(`Drift detected between ${src} and ${dst}`);
      mismatch = true;
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    console.log(`Synced ${path.relative(root, src)} -> ${path.relative(root, dst)}`);
  }
}

if (checkOnly && mismatch) {
  process.exit(1);
}
if (checkOnly) {
  console.log("All shared GPC drafting policy files match.");
}
