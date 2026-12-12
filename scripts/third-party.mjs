import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const lock = JSON.parse(readFileSync(new URL('package-lock.json', root), 'utf8'));
const packages = new Map();
for (const [path, pkg] of Object.entries(lock.packages)) {
  const name = path.split('node_modules/').at(-1);
  if (!name) continue;
  if (!pkg.license) throw new Error(`Missing license for ${name}@${pkg.version}`);
  packages.set(`${name}@${pkg.version}`, pkg.license);
}
const rows = [...packages].sort(([a], [b]) => a < b ? -1 : a === b ? 0 : 1)
  .map(([name, license]) => `| ${name} | ${license} |`).join('\n');
const output = `# Third-party licenses\n\nThe table covers npm packages in the pinned lockfile, including development and platform-specific packages.\n\n| Package | License |\n| --- | --- |\n${rows}\n`;
const file = new URL('THIRD_PARTY.md', root);
if (!process.argv.includes('--check')) writeFileSync(file, output);
else if (readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== output) throw new Error('Regenerate THIRD_PARTY.md with node scripts/third-party.mjs');
