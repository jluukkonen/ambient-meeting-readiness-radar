import { execFileSync } from 'node:child_process';

/**
 * Automated guardrail & failsafe checker for Visual-Only AI passes (e.g. MiniMax).
 *
 * Ensures:
 *  1. Only approved visual files were edited (no backend, data, Demo mode, or config drift).
 *  2. Private ./data/personal.rl is never staged or tracked.
 *  3. TypeScript prop contracts compile cleanly (`npm run lint`).
 *  4. Production Vite bundle builds cleanly (`npm run build`).
 *  5. Core unit tests still pass (`npm test`).
 */

const ALLOWED_VISUAL_FILES = new Set([
  'src/components/KoiPondCanvas.tsx',
  'src/components/AmbientOrb.tsx',
  'src/components/ApplePersonalShell.tsx',
  'src/components/ContextGraphPanel.tsx',
  'src/index.css',
  'desktop/index.html',
]);

const ALLOWED_VISUAL_PREFIXES = ['src/components/pond/'];

function run(cmd: string, args: string[]): string {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function runInherited(cmd: string, args: string[]): void {
  execFileSync(cmd, args, { stdio: 'inherit' });
}

const skipFileScopeCheck = process.argv.includes('--allow-all');

// 1. Verify personal.rl is never tracked or staged
const staged = run('git', ['diff', '--cached', '--name-only'])
  .split('\n')
  .map((s) => s.trim())
  .filter(Boolean);
if (staged.some((f) => f.includes('personal.rl'))) {
  console.error('❌ FAILSAFE TRIGGERED: Private data/personal.rl is staged in Git! Run: git reset HEAD data/personal.rl');
  process.exit(1);
}

// 2. Check modified & untracked working tree files against visual whitelist
if (!skipFileScopeCheck) {
  const statusLines = run('git', ['status', '--porcelain', '-uall'])
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter(Boolean);

  const violations: string[] = [];
  const touchedAllowed: string[] = [];

  for (const line of statusLines) {
    const filePath = line.slice(3).trim().replace(/^"(.*)"$/, '$1');
    if (!filePath || filePath === 'VISUAL_AI_HANDOFF.md') continue;
    if (
      ALLOWED_VISUAL_FILES.has(filePath) ||
      ALLOWED_VISUAL_PREFIXES.some((p) => filePath.startsWith(p))
    ) {
      touchedAllowed.push(filePath);
    } else {
      violations.push(filePath);
    }
  }

  if (violations.length > 0) {
    console.error('\n❌ VISUAL GUARDRAIL VIOLATION — Out-of-scope files were modified:');
    for (const v of violations) {
      console.error(`   • ${v}`);
    }
    console.error('\nAllowed visual-only files & folders:');
    for (const a of ALLOWED_VISUAL_FILES) {
      console.error(`   ✓ ${a}`);
    }
    for (const p of ALLOWED_VISUAL_PREFIXES) {
      console.error(`   ✓ ${p}*`);
    }
    console.error('\nTo immediately revert unauthorized edits:');
    console.error(`   git checkout -- ${violations.map((v) => JSON.stringify(v)).join(' ')}\n`);
    process.exit(1);
  }

  console.log(
    touchedAllowed.length > 0
      ? `✓ File scope check passed (${touchedAllowed.length} allowed visual file${touchedAllowed.length === 1 ? '' : 's'} modified).`
      : '✓ File scope check passed (working tree clean).'
  );
}

// 3. TypeScript prop contract & compilation check
console.log('\n→ Running TypeScript contract check (npm run lint)…');
runInherited('npm', ['run', 'lint']);

// 4. Production build check
console.log('\n→ Running Vite build check (npm run build)…');
runInherited('npm', ['run', 'build']);

// 5. Unit tests check
console.log('\n→ Running unit tests (npm test)…');
runInherited('npm', ['test']);

console.log('\n✅ ALL VISUAL GUARDRAILS PASSED — safe to preview at http://localhost:3000');
