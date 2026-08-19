#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const JOBS = [
  {
    label: 'format',
    color: '\x1b[38;5;75m',
    cmd: npm,
    args: ['run', 'format:check'],
  },
  {
    label: 'lint',
    color: '\x1b[38;5;213m',
    cmd: npm,
    args: ['run', 'lint'],
  },
  {
    label: 'types',
    color: '\x1b[38;5;81m',
    cmd: npm,
    args: ['run', 'typecheck'],
  },
  {
    label: 'test',
    color: '\x1b[38;5;114m',
    cmd: npm,
    args: ['test'],
  },
  {
    label: 'build',
    color: '\x1b[38;5;215m',
    cmd: npm,
    args: ['run', 'build'],
  },
];

function parseMode(argv) {
  const args = argv.slice(2);
  if (args.length === 0 || args[0] === '--quiet') return 'quiet';
  if (args.length === 1 && ['-v', '--verbose'].includes(args[0] ?? ''))
    return 'verbose';
  throw new Error('usage: check.mjs [--verbose|--quiet]');
}

const isTTY = process.stdout.isTTY ?? false;
const ansi = (code) => (isTTY ? code : '');
const RESET = ansi('\x1b[0m');
const BOLD = ansi('\x1b[1m');
const DIM = ansi('\x1b[2m');
const GREEN = ansi('\x1b[32m');
const RED = ansi('\x1b[31m');

function prefix(job) {
  return `${ansi(job.color)}${BOLD}${job.label}${RESET}${DIM} |${RESET} `;
}

const live = new Set();
let shutdownReason = null;

function killTree(child, signal = 'SIGTERM') {
  if (child.process.pid === undefined) return;
  try {
    process.kill(-child.process.pid, signal);
  } catch {}
}

function shutdown(reason, signal = 'SIGTERM') {
  if (shutdownReason !== null) return;
  shutdownReason = reason;
  for (const child of live) killTree(child, signal);
}

process.on('SIGINT', () => shutdown('user-signal', 'SIGINT'));
process.on('SIGTERM', () => shutdown('user-signal', 'SIGTERM'));

function capture(stream, onLine) {
  const lines = createInterface({ input: stream, terminal: false });
  lines.on('line', onLine);
}

function spawnJob(job, mode) {
  const childProcess = spawn(job.cmd, job.args, {
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...(isTTY ? { FORCE_COLOR: '1' } : {}) },
  });
  const output = [];
  const onLine = (line) => {
    if (mode === 'verbose') process.stdout.write(`${prefix(job)}${line}\n`);
    else output.push(line);
  };
  if (childProcess.stdout === null || childProcess.stderr === null)
    throw new Error(`spawn for ${job.label} produced null stdio pipes`);
  capture(childProcess.stdout, onLine);
  capture(childProcess.stderr, onLine);

  const done = new Promise((resolve) => {
    childProcess.once('close', (code, signal) => {
      resolve({
        label: job.label,
        code: code ?? (signal === null ? 1 : 143),
        killed: signal !== null,
      });
    });
    childProcess.once('error', (error) => {
      output.push(`spawn error: ${error.message}`);
      resolve({ label: job.label, code: 127, killed: false });
    });
  });
  return { job, process: childProcess, output, done };
}

function reportOutcome(child, outcome, mode) {
  if (outcome.code === 0) {
    process.stdout.write(`${GREEN}${BOLD}PASS${RESET} ${outcome.label}\n`);
    return true;
  }
  process.stdout.write(
    `${RED}${BOLD}FAIL${RESET} ${outcome.label} ${DIM}(exit ${outcome.code})${RESET}\n`,
  );
  if (mode === 'quiet') {
    const linePrefix = prefix(child.job);
    for (const line of child.output)
      process.stdout.write(`${linePrefix}${line}\n`);
  }
  return false;
}

async function main() {
  const mode = parseMode(process.argv);
  for (const job of JOBS) live.add(spawnJob(job, mode));
  const pending = new Set(live);
  let failed = false;

  while (pending.size > 0) {
    const { child, outcome } = await Promise.race(
      [...pending].map(async (candidate) => ({
        child: candidate,
        outcome: await candidate.done,
      })),
    );
    pending.delete(child);
    live.delete(child);
    if (outcome.killed && shutdownReason !== null) continue;
    if (reportOutcome(child, outcome, mode)) continue;
    failed = true;
    shutdown('fail-fast');
  }

  return shutdownReason === 'user-signal' ? 130 : failed ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    shutdown('fail-fast');
    console.error(error);
    process.exitCode = 1;
  },
);
