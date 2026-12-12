// Checks (and where the tool supports it, refreshes) the credentials and tools this repo needs.
//   node scripts/check-creds.mjs            report; exit 1 if anything required is missing
//   node scripts/check-creds.mjs --warn     report only, never fail
// Never prints secret values: only whether they are present.
// Logging in is the owner's job: this script prints the command to run, it never enters credentials.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const file = (p) => new URL(`../${p}`, import.meta.url);
const profile = JSON.parse(readFileSync(file('game.profile.json'), 'utf8'));
const stage = Number(profile.stage ?? 1);
const results = [];

function run(command, args) {
  // shell: true so .cmd shims (npx, wrangler) resolve on Windows; arguments are fixed strings.
  const r = spawnSync([command, ...args].join(' '), { cwd: root, shell: true, encoding: 'utf8', timeout: 60_000 });
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() };
}

function report(name, status, detail, fix = '') {
  results.push({ name, status, detail, fix });
}

function devVars() {
  if (!existsSync(file('.dev.vars'))) return null;
  const vars = {};
  for (const line of readFileSync(file('.dev.vars'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/);
    if (m) vars[m[1]] = m[2];
  }
  return vars;
}

// 1. Node matches .nvmrc
const wanted = readFileSync(file('.nvmrc'), 'utf8').trim();
const have = process.version.replace(/^v/, '');
report('Node', have === wanted ? 'ok' : 'missing', `have ${have}, want ${wanted}`, `nvm install ${wanted}; nvm use ${wanted}`);

// 2. git identity and no signing
const name = run('git', ['config', 'user.name']);
const email = run('git', ['config', 'user.email']);
report('git identity', name.ok && email.ok ? 'ok' : 'missing', name.ok ? 'user.name and user.email set' : 'not set',
  'git config user.name "<name>"; git config user.email "<email>"');
const sign = run('git', ['config', 'commit.gpgsign']);
report('git signing off', sign.out === 'false' ? 'ok' : 'warn', `commit.gpgsign=${sign.out || 'unset'}`, 'git config commit.gpgsign false');

// 3. GitHub CLI (stage 2: pull requests, branch protection, template repos)
const gh = run('gh', ['auth', 'status']);
report('GitHub (gh)', gh.ok ? 'ok' : stage >= 2 ? 'missing' : 'warn',
  gh.ok ? (gh.out.match(/Logged in to \S+ account \S+/)?.[0] ?? 'logged in') : 'not logged in or gh not installed',
  'gh auth login   (or: gh auth refresh)');

// 4. Cloudflare (wrangler whoami also refreshes an expired OAuth token)
const localWrangler = existsSync(file('node_modules/.bin/wrangler')) || existsSync(file('node_modules/.bin/wrangler.cmd'));
if (!localWrangler) report('Cloudflare (wrangler)', 'warn', 'wrangler not installed in this project', 'npm install');
else {
  const cf = run('npx', ['--no-install', 'wrangler', 'whoami']);
  const authed = cf.ok && !/not authenticated|You are not logged in/i.test(cf.out);
  report('Cloudflare (wrangler)', authed ? 'ok' : stage >= 2 ? 'missing' : 'warn',
    authed ? (cf.out.match(/associated with the email \S+/)?.[0] ?? 'logged in') : 'not logged in',
    'npx wrangler login');
}

// 5. Local secrets file
const vars = devVars();
report('.dev.vars', vars ? 'ok' : 'missing', vars ? 'present' : 'missing (needed by npm run dev and the MCP dev login)',
  'copy .dev.vars.example .dev.vars');
if (vars) report('MCP dev login', vars.MCP_DEV_LOGIN === '1' ? 'ok' : 'missing',
  'MCP_DEV_LOGIN must be "1" locally so playtest agents can use /mcp', 'set MCP_DEV_LOGIN="1" in .dev.vars');

// 6. Audio generator key, only when the rules want narration and clips are still to record
if (profile.narration) {
  const key = process.env.ELEVENLABS_API_KEY || vars?.ELEVENLABS_API_KEY;
  report('ElevenLabs key', key ? 'ok' : 'warn', key ? 'present (value not shown)' : 'not set; needed only to (re)record narration',
    'add ELEVENLABS_API_KEY to .dev.vars or the OS keychain');
}

// 7. Secret scanner used by the gate
const exe = process.platform === 'win32' ? 'trufflehog.exe' : 'trufflehog';
const truffle = process.env.TRUFFLEHOG_PATH ?? (existsSync(file(`.tools/trufflehog/${exe}`)) ? `.tools/trufflehog/${exe}` : 'trufflehog');
const th = run(`"${truffle}"`, ['--version']);
report('TruffleHog', th.ok ? 'ok' : 'missing', th.ok ? th.out.split('\n')[0] : 'not found', 'install 3.100.1 to .tools/trufflehog/ or set TRUFFLEHOG_PATH');

// 8. Production MCP login lives in Cloudflare, not on this machine
if (profile.mcp && stage >= 2)
  report('Cloudflare Access (MCP)', 'info', 'ACCESS_TEAM_DOMAIN / ACCESS_AUD are set in Cloudflare build settings; verify an unauthenticated /mcp call returns 401', '');

const icon = { ok: 'OK     ', warn: 'WARN   ', missing: 'MISSING', info: 'INFO   ' };
console.log(`Credentials and tools (stage ${stage})\n`);
for (const r of results) {
  console.log(`${icon[r.status]}  ${r.name}: ${r.detail}`);
  if (r.status !== 'ok' && r.fix) console.log(`         fix: ${r.fix}`);
}
const missing = results.filter((r) => r.status === 'missing');
if (missing.length && !process.argv.includes('--warn')) {
  console.log(`\n${missing.length} required item(s) missing. The owner runs the fix commands; agents never enter credentials.`);
  process.exitCode = 1;
}
