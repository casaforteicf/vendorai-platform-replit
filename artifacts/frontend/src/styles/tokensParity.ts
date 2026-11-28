/* Paridade entre lib/vendor-brand/src/tokens.ts e lib/vendor-brand/src/theme.css (D-01).
 *
 * Motivo: o TS alimenta e-mail/PDF/mobile e o CSS alimenta o app. Quando um valor
 * muda só de um lado, os dois produtos divergem sem erro de build.
 *
 * Este módulo é puro (sem React, sem DOM) e é usado por:
 * - artifacts/frontend/src/styles/tokensParity.test.ts (gate vitest);
 * - scripts/design-tokens-parity.mjs (evidência imediata, Node >= 24).
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export type ParityIssueKind = "missing-in-ts" | "missing-in-css" | "value-mismatch";

export interface ParityIssue {
  kind: ParityIssueKind;
  name: string;
  tsValue?: string;
  cssValue?: string;
}

export interface ParityResult {
  ok: boolean;
  checked: number;
  issues: ParityIssue[];
  /** Variáveis do :root sem par no TS. Informativo: o CSS tem tokens legítimos a mais. */
  cssOnly: string[];
}

export interface TokenMapping {
  ts: string;
  css: string;
  scope: "root" | "dark";
}

export const TOKEN_MAPPINGS: TokenMapping[] = [
  { ts: "colors.primary", css: "--vendor-primary", scope: "root" },
  { ts: "colors.primaryStrong", css: "--vendor-primary-strong", scope: "root" },
  { ts: "colors.primarySoft", css: "--vendor-primary-soft", scope: "root" },
  { ts: "colors.info", css: "--vendor-info", scope: "root" },
  { ts: "colors.success", css: "--vendor-success", scope: "root" },
  { ts: "colors.warning", css: "--vendor-warning", scope: "root" },
  { ts: "colors.destructive", css: "--vendor-destructive", scope: "root" },
  { ts: "colors.ink", css: "--vendor-ink", scope: "root" },
  { ts: "colors.canvas", css: "--vendor-canvas", scope: "root" },
  { ts: "colors.surface", css: "--vendor-surface", scope: "root" },
  { ts: "colors.muted", css: "--vendor-muted", scope: "root" },
  { ts: "colors.border", css: "--vendor-border", scope: "root" },
  { ts: "colors.darkCanvas", css: "--vendor-canvas", scope: "dark" },
  { ts: "colors.darkSurface", css: "--vendor-surface", scope: "dark" },
  { ts: "colors.darkMuted", css: "--vendor-muted", scope: "dark" },
  { ts: "colors.darkBorder", css: "--vendor-border", scope: "dark" },
  { ts: "typography.web.body", css: "--vendor-text-body", scope: "root" },
  { ts: "typography.web.label", css: "--vendor-text-label", scope: "root" },
  { ts: "typography.web.h1", css: "--vendor-text-h1", scope: "root" },
  { ts: "typography.web.h2", css: "--vendor-text-h2", scope: "root" },
  { ts: "typography.web.h3", css: "--vendor-text-h3", scope: "root" },
  { ts: "radius.sm", css: "--vendor-radius-sm", scope: "root" },
  { ts: "radius.md", css: "--vendor-radius-md", scope: "root" },
  { ts: "radius.lg", css: "--vendor-radius-lg", scope: "root" },
  { ts: "radius.xl", css: "--vendor-radius-xl", scope: "root" },
];

/** Normaliza para comparação: hex minúsculo, número vira px, aspas removidas. */
export function normalizeValue(raw: string): string {
  const value = raw.trim().replace(/^['"`]|['"`]$/g, "").toLowerCase();
  if (/^-?\d+(\.\d+)?$/.test(value)) return `${value}px`;
  return value;
}

export function stripTsComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/[^\n]*/g, "$1");
}

export function stripCssComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

function skipString(source: string, start: number): number {
  const quote = source[start];
  let i = start + 1;
  while (i < source.length) {
    if (source[i] === "\\") {
      i += 2;
      continue;
    }
    if (source[i] === quote) return i + 1;
    i++;
  }
  return i;
}

function readValue(source: string, start: number): { raw: string; end: number } {
  const first = source[start];
  if (first === '"' || first === "'" || first === "`") {
    const end = skipString(source, start);
    return { raw: source.slice(start, end), end };
  }
  let i = start;
  while (i < source.length && !",}\n".includes(source[i])) i++;
  return { raw: source.slice(start, i), end: i };
}

/**
 * Lê o objeto literal de tokens.ts e devolve mapa achatado ("colors.primary" → valor).
 * Parser pequeno e intencional: tokens.ts é um literal estático, sem chaves computadas.
 */
export function parseTsTokens(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  const s = stripTsComments(source);
  const stack: string[] = [];
  let i = 0;

  while (i < s.length) {
    const ch = s[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      i = skipString(s, i);
      continue;
    }
    if (ch === "}") {
      stack.pop();
      i++;
      continue;
    }
    if (ch === "{") {
      i++;
      continue;
    }
    if (ch === ":") {
      i++;
      continue;
    }
    const match = /^[A-Za-z_$][\w$]*/.exec(s.slice(i));
    if (!match) {
      i++;
      continue;
    }
    const word = match[0];
    let j = i + word.length;
    while (j < s.length && /\s/.test(s[j])) j++;

    if (s[j] !== ":") {
      i = j;
      continue;
    }

    j++;
    while (j < s.length && /\s/.test(s[j])) j++;

    if (s[j] === "{") {
      stack.push(word);
      i = j + 1;
      continue;
    }

    const value = readValue(s, j);
    out[[...stack, word].join(".")] = normalizeValue(value.raw);
    i = value.end;
  }

  return out;
}

function findBlockEnd(source: string, start: number): number {
  let depth = 1;
  let i = start;
  while (i < source.length && depth > 0) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") depth--;
    if (depth === 0) return i;
    i++;
  }
  return source.length;
}

/** Lê as variáveis de :root e .dark do CSS. */
export function parseCssTokens(source: string): { root: Record<string, string>; dark: Record<string, string> } {
  const clean = stripCssComments(source);
  const result: { root: Record<string, string>; dark: Record<string, string> } = { root: {}, dark: {} };
  const blockRe = /(:root|\.dark)\s*\{/g;
  let match: RegExpExecArray | null;

  while ((match = blockRe.exec(clean))) {
    const bodyStart = blockRe.lastIndex;
    const bodyEnd = findBlockEnd(clean, bodyStart);
    const body = clean.slice(bodyStart, bodyEnd);
    const target = match[1] === ":root" ? result.root : result.dark;
    const declRe = /(--[\w-]+)\s*:\s*([^;]+);/g;
    let decl: RegExpExecArray | null;
    while ((decl = declRe.exec(body))) {
      target[decl[1]] = normalizeValue(decl[2]);
    }
    blockRe.lastIndex = bodyEnd + 1;
  }

  return result;
}

export function compareTokens(
  ts: Record<string, string>,
  css: { root: Record<string, string>; dark: Record<string, string> },
): ParityResult {
  const issues: ParityIssue[] = [];
  const mappedCss = new Set<string>();
  let checked = 0;

  for (const mapping of TOKEN_MAPPINGS) {
    checked++;
    mappedCss.add(mapping.css);
    const scope = mapping.scope === "dark" ? css.dark : css.root;
    const tsValue = ts[mapping.ts];
    const cssValue = scope[mapping.css];
    const cssLabel = mapping.scope === "dark" ? `${mapping.css} (.dark)` : mapping.css;

    if (tsValue === undefined) {
      issues.push({ kind: "missing-in-ts", name: mapping.ts });
    }
    if (cssValue === undefined) {
      issues.push({ kind: "missing-in-css", name: cssLabel });
    }
    if (tsValue !== undefined && cssValue !== undefined && tsValue !== cssValue) {
      issues.push({ kind: "value-mismatch", name: `${mapping.ts} ↔ ${cssLabel}`, tsValue, cssValue });
    }
  }

  const cssOnly = Object.keys(css.root).filter((name) => !mappedCss.has(name));
  return { ok: issues.length === 0, checked, issues, cssOnly };
}

export function defaultPaths(): { tokensPath: string; themePath: string } {
  const repoRoot = new URL("../../../../", import.meta.url);
  return {
    tokensPath: fileURLToPath(new URL("lib/vendor-brand/src/tokens.ts", repoRoot)),
    themePath: fileURLToPath(new URL("lib/vendor-brand/src/theme.css", repoRoot)),
  };
}

export function runParity(paths: { tokensPath: string; themePath: string } = defaultPaths()): ParityResult {
  const ts = parseTsTokens(readFileSync(paths.tokensPath, "utf8"));
  const css = parseCssTokens(readFileSync(paths.themePath, "utf8"));
  return compareTokens(ts, css);
}
