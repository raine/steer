#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import {
  accessSync,
  chmodSync,
  constants,
  mkdirSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

const explicit = process.argv.includes('--force');
const omitted = new Set(
  (process.env.npm_config_omit ?? '').split(/[\s,]+/).filter(Boolean),
);
const production =
  process.env.NODE_ENV === 'production' ||
  process.env.npm_config_production === 'true' ||
  omitted.has('dev');

if (production && !explicit) {
  console.log('[hooks] skipped for production install');
  process.exit(0);
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

let repoRoot;
let commonDir;
try {
  repoRoot = git('rev-parse', '--show-toplevel');
  commonDir = git('rev-parse', '--git-common-dir');
} catch {
  console.log('[hooks] skipped outside a Git checkout');
  process.exit(0);
}

const absoluteCommonDir = isAbsolute(commonDir)
  ? commonDir
  : resolve(repoRoot, commonDir);
const hooksDir = resolve(absoluteCommonDir, 'hooks');
const hookName = 'pre-commit';
const trackedHook = resolve(repoRoot, '.githooks', hookName);
const hookPath = resolve(hooksDir, hookName);

try {
  accessSync(trackedHook, constants.X_OK);
} catch {
  console.error(
    `error: tracked hook is missing or not executable: ${trackedHook}`,
  );
  process.exit(1);
}

mkdirSync(hooksDir, { recursive: true });
try {
  execFileSync('git', ['config', '--local', '--unset', 'core.hooksPath'], {
    stdio: 'ignore',
  });
} catch {}

writeFileSync(
  hookPath,
  `#!/usr/bin/env bash
set -euo pipefail

worktree_root="$(git rev-parse --show-toplevel)"
tracked_hook="$worktree_root/.githooks/${hookName}"

if [[ ! -x "$tracked_hook" ]]; then
  echo "error: tracked ${hookName} hook is missing or not executable: $tracked_hook" >&2
  exit 1
fi

exec "$tracked_hook" "$@"
`,
);
chmodSync(hookPath, 0o755);

console.log(`[hooks] installed ${hookName} in ${hooksDir}`);
