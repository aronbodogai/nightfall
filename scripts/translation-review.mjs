import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (language) => JSON.parse(readFileSync(new URL(`src/shared/i18n/${language}.json`, root), 'utf8'));
function lines(record, prefix = '') {
  return Object.entries(record).flatMap(([key, value]) => typeof value === 'string' ? [[`${prefix}${key}`, value]] : lines(value, `${prefix}${key}.`));
}
const hu = new Map(lines(read('hu')));
const rows = lines(read('en')).map(([key, en]) => `| ${key} | ${en} | ${hu.get(key)} |`);
const output = `# Translation review\n\nHungarian strings are pending native-speaker review. Each Hungarian rules caption should convey the same rule as the English caption.\n\n| Key | English | Hungarian |\n| --- | --- | --- |\n${rows.join('\n')}\n`;
const file = new URL('TRANSLATION_REVIEW.md', root);
if (!process.argv.includes('--check')) writeFileSync(file, output);
else if (readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== output) throw new Error('Regenerate TRANSLATION_REVIEW.md with node scripts/translation-review.mjs');
