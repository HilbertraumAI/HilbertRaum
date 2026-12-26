// Reader snapshot fts-query.cjs: apps/desktop/src/main/services/fts.ts at v0.1.66 (c62a45f24d99917060c5bd2e002b23ed8ce6c652),
// bundled by scripts/release/snapshot-readers.mjs with vite 6.4.6 in library mode (CommonJS, node:* imports only).
// Generated from the tag: never edit; rerun the recipe. Provenance: fts-query.provenance.json.
"use strict";
Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
const DOTLESS_I = String.fromCharCode(305);
const I_WITH_DOT_ABOVE = "i" + String.fromCharCode(775);
function lowerCaseNfc(text) {
  return text.normalize("NFC").toLowerCase().replaceAll(I_WITH_DOT_ABOVE, "i");
}
const MAX_QUERY_TOKENS = 32;
function dotlessISpellings(token) {
  if (!token.includes(DOTLESS_I)) return [];
  const capitals = token.replaceAll(DOTLESS_I, "i");
  const capitalFirst = token.startsWith(DOTLESS_I) ? "i" + token.slice(DOTLESS_I.length) : capitals;
  return capitalFirst === capitals ? [capitals] : [capitalFirst, capitals];
}
function buildFtsMatchQuery(question) {
  const tokens = lowerCaseNfc(question).match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) ?? [];
  if (tokens.length === 0) return null;
  const phrases = tokens.slice(0, MAX_QUERY_TOKENS);
  const seen = new Set(phrases);
  for (const token of tokens) {
    if (phrases.length >= MAX_QUERY_TOKENS) break;
    for (const spelling of dotlessISpellings(token)) {
      if (phrases.length >= MAX_QUERY_TOKENS) break;
      if (seen.has(spelling)) continue;
      seen.add(spelling);
      phrases.push(spelling);
    }
  }
  return phrases.map((t) => `"${t}"`).join(" OR ");
}
exports.buildFtsMatchQuery = buildFtsMatchQuery;
