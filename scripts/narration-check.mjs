// Checks the bundled English narration (NFR-LIC-1, NFR-PERF-5): one MP3 per `ex.s*` caption, each at most
// 250 KB, every clip listed in NARRATION.md, and no clip without a caption. Needs no generator key.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const profile = JSON.parse(readFileSync(join(root, 'game.profile.json'), 'utf8'));
if (!profile.narration) {
  console.log('narration: off in game.profile.json');
  process.exit(0);
}
const captions = Object.keys(JSON.parse(readFileSync(join(root, 'src/shared/i18n/en.json'), 'utf8')).ex ?? {});
const folder = join(root, 'src/client/narration/en');
const manifest = existsSync(join(root, 'NARRATION.md')) ? readFileSync(join(root, 'NARRATION.md'), 'utf8') : '';
const problems = [];
const warnings = [];
// A clip the manifest marks as pending (its row says **pending**) warns instead of failing; the walkthrough
// shows its caption for a reading time instead (NFR-L10N-7).
const pending = (key) => manifest.split('\n').some((line) => line.includes('`ex.' + key + '`') && line.includes('**pending**'));
if (!captions.length) problems.push('en.json has no ex.s* captions');
for (const key of captions) {
  const file = join(folder, `${key}.mp3`);
  if (!existsSync(file)) {
    (pending(key) ? warnings : problems).push(`missing clip src/client/narration/en/${key}.mp3`);
    continue;
  }
  const size = statSync(file).size;
  if (size > 250 * 1024) problems.push(`${key}.mp3 is ${Math.round(size / 1024)} KB (limit 250 KB)`);
  const head = readFileSync(file).subarray(0, 3);
  if (!(head.toString('latin1') === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0))) problems.push(`${key}.mp3 is not an MP3 file`);
  if (!manifest.includes(`\`ex.${key}\``)) problems.push(`NARRATION.md does not list ex.${key}`);
}
for (const file of existsSync(folder) ? readdirSync(folder) : []) {
  const key = file.replace(/\.mp3$/, '');
  if (!captions.includes(key)) problems.push(`clip ${file} has no caption`);
}
if (problems.length) {
  console.error(`narration: ${problems.length} problem(s)\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
for (const warning of warnings) console.warn(`narration: warning: ${warning} (marked pending in NARRATION.md)`);
console.log(`narration: ${captions.length - warnings.length} of ${captions.length} clips ok`);
