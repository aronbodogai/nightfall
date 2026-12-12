import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const executable = process.platform === 'win32' ? 'trufflehog.exe' : 'trufflehog';
const local = fileURLToPath(new URL(`../.tools/trufflehog/${executable}`, import.meta.url));
const scanner = process.env.TRUFFLEHOG_PATH ?? (existsSync(local) ? local : executable);
const check = spawnSync(scanner, ['filesystem', '--no-update', '--no-verification', '--fail', '--fail-on-scan-errors', '--exclude-paths', 'scripts/secret-scan-excludes.txt', '.'], {
  cwd: root, stdio: ['ignore', 'ignore', 'inherit'],
});
if (check.error) throw check.error;
if (check.status !== 0) {
  console.error('TruffleHog found a match or could not complete its scan. Inspect the results locally before pushing.');
  process.exitCode = check.status ?? 1;
} else console.log('TruffleHog scan passed.');
