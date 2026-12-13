// Renders NON_FUNCTIONAL_REQUIREMENTS.md from nfr/BASELINE.md + game.profile.json.
//   node scripts/render-nfr.mjs          write the file
//   node scripts/render-nfr.mjs --check  fail if the file is out of date (used by the gate and CI)
// No dependencies, so it runs before `npm install` on a fresh copy of the template.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROW = /^\|\s*(NFR-[A-Z0-9]+-[0-9A-Z]+)\s*\|/;
const DIRECTIVE = /<!-- (?:if ([^>]*?)|endif) -->/g;

export function lookup(profile, path) {
  return path.split('.').reduce((value, key) => (value == null ? undefined : value[key]), profile);
}

function evaluate(profile, expression) {
  const expr = expression.trim();
  if (expr.startsWith('!')) return !evaluate(profile, expr.slice(1));
  const eq = expr.indexOf('=');
  if (eq !== -1) return String(lookup(profile, expr.slice(0, eq).trim())) === expr.slice(eq + 1).trim();
  const value = lookup(profile, expr);
  if (value === undefined) throw new Error(`Condition "${expr}" names a key missing from game.profile.json`);
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
}

function conditionals(profile, text) {
  // A directive alone on its line takes its line break with it.
  text = text.replace(/^[ \t]*(<!-- (?:if [^>]*?|endif) -->)[ \t]*\r?\n/gm, '$1');
  const stack = [];
  let out = '';
  let last = 0;
  const visible = () => stack.every(Boolean);
  for (const match of text.matchAll(DIRECTIVE)) {
    if (visible()) out += text.slice(last, match.index);
    last = match.index + match[0].length;
    if (match[1] !== undefined) stack.push(visible() && evaluate(profile, match[1]));
    else if (stack.pop() === undefined) throw new Error('endif without a matching if');
  }
  if (stack.length) throw new Error(`${stack.length} unclosed if directive(s)`);
  return out + text.slice(last);
}

function placeholders(profile, text) {
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, path) => {
    const value = lookup(profile, path);
    if (value === undefined || value === null) throw new Error(`Placeholder {{${path}}} has no value in game.profile.json`);
    if (Array.isArray(value)) return value.length ? value.join(', ') : 'none';
    if (value === '') return 'none';
    return String(value);
  });
}

const cell = (value) => String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');

function requireReason(id, entry) {
  if (!entry || typeof entry.reason !== 'string' || !entry.reason.trim())
    throw new Error(`${id}: every override and addition needs a "reason" that cites GAME_RULES.md`);
}

function applyOverrides(profile, text) {
  const overrides = profile.nfrOverrides ?? {};
  const additions = profile.nfrAdditions ?? [];
  const lines = text.split('\n');
  const seen = new Set();
  const ids = new Set(lines.map((l) => l.match(ROW)?.[1]).filter(Boolean));
  const out = [];
  for (const line of lines) {
    const id = line.match(ROW)?.[1];
    const entry = id && overrides[id];
    if (!entry) { out.push(line); continue; }
    requireReason(id, entry);
    seen.add(id);
    if (entry.drop) continue;
    const cells = line.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
    if (cells.length !== 4) throw new Error(`${id}: expected 4 table cells, found ${cells.length}`);
    const [, requirement, target, check] = cells;
    out.push(`| ${id} † | ${cell(entry.requirement ?? requirement)} | ${cell(entry.target ?? target)} | ${cell(entry.check ?? check)} |`);
  }
  const missing = Object.keys(overrides).filter((id) => !seen.has(id));
  if (missing.length)
    throw new Error(`Overrides name requirements that are not in the rendered baseline: ${missing.join(', ')} (unknown ID, or removed by a profile condition)`);

  for (const add of additions) {
    for (const key of ['id', 'requirement', 'target', 'check'])
      if (!add?.[key]) throw new Error(`nfrAdditions entry is missing "${key}"`);
    requireReason(add.id, add);
    if (!ROW.test(`| ${add.id} |`)) throw new Error(`${add.id}: IDs look like NFR-GAME-1`);
    if (ids.has(add.id)) throw new Error(`${add.id} already exists in the baseline; use nfrOverrides instead`);
    ids.add(add.id);
  }

  let body = out.join('\n').trimEnd() + '\n';
  if (additions.length) {
    body += '\n## Game-specific requirements\n\nAdded by the game rules; not in the baseline.\n\n| ID | Requirement | Target | Check |\n| --- | --- | --- | --- |\n';
    body += additions.map((a) => `| ${a.id} | ${cell(a.requirement)} | ${cell(a.target)} | ${cell(a.check)} |`).join('\n') + '\n';
  }
  body += '\n## Overrides from the game rules\n\n';
  const changes = [
    ...Object.entries(overrides).map(([id, e]) => [id, e.drop ? 'Dropped' : 'Changed', e.reason]),
    ...additions.map((a) => [a.id, 'Added', a.reason]),
  ];
  body += changes.length
    ? 'Rows marked † differ from the baseline.\n\n| ID | Change | Reason |\n| --- | --- | --- |\n' +
      changes.map(([id, kind, reason]) => `| ${id} | ${kind} | ${cell(reason)} |`).join('\n') + '\n'
    : 'None. Every requirement is the baseline target, filled in from `game.profile.json`.\n';
  return body;
}

export const HOST_ZONE = 'aroncreates.com';

function checkDomain(domain) {
  const label = typeof domain === 'string' && domain.endsWith(`.${HOST_ZONE}`) ? domain.slice(0, -HOST_ZONE.length - 1) : '';
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) {
    throw new Error(`game.profile.json domain must be one subdomain of ${HOST_ZONE}, e.g. "<slug>.${HOST_ZONE}"; got ${JSON.stringify(domain)}`);
  }
}

export function render(baseline, profile) {
  checkDomain(profile.domain);
  const noHeaderComment = baseline.replace(/<!--\r?\n[\s\S]*?-->\r?\n?/g, '');
  let text = conditionals(profile, noHeaderComment);
  text = placeholders(profile, text);
  text = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  const notice = '<!-- Generated by scripts/render-nfr.mjs from nfr/BASELINE.md + game.profile.json. Do not edit by hand. -->\n';
  return notice + applyOverrides(profile, text);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = new URL('../', import.meta.url);
  const baseline = readFileSync(new URL('nfr/BASELINE.md', root), 'utf8');
  const profile = JSON.parse(readFileSync(new URL('game.profile.json', root), 'utf8'));
  const output = render(baseline, profile);
  const file = new URL('NON_FUNCTIONAL_REQUIREMENTS.md', root);
  if (!process.argv.includes('--check')) {
    writeFileSync(file, output);
    console.log('Wrote NON_FUNCTIONAL_REQUIREMENTS.md');
  } else {
    let current = '';
    try { current = readFileSync(file, 'utf8').replaceAll('\r\n', '\n'); } catch {}
    if (current !== output) {
      console.error('NON_FUNCTIONAL_REQUIREMENTS.md is out of date. Run: node scripts/render-nfr.mjs');
      process.exitCode = 1;
    } else console.log('NON_FUNCTIONAL_REQUIREMENTS.md is up to date.');
  }
}
