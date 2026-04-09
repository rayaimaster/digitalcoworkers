#!/usr/bin/env node

const { existsSync, readFileSync } = require('node:fs');
const { resolve, dirname } = require('node:path');
const { spawn } = require('node:child_process');

const packageRoot = resolve(dirname(__filename), '..');
const repoRoot = resolve(packageRoot, '..', '..');

const externallyProvidedEnvKeys = new Set(
  Object.entries(process.env)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key)
);

function parseEnvValue(rawValue) {
  const trimmed = rawValue.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
    || (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseEnvFile(contents) {
  const values = {};

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const normalized = line.startsWith('export ') ? line.slice(7).trim() : line;
    const separatorIndex = normalized.indexOf('=');
    if (separatorIndex <= 0) continue;

    const key = normalized.slice(0, separatorIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    const value = normalized.slice(separatorIndex + 1);
    values[key] = parseEnvValue(value);
  }

  return values;
}

function loadEnvFiles() {
  const candidates = [
    resolve(repoRoot, '.env'),
    resolve(repoRoot, '.env.local'),
    resolve(repoRoot, 'services', 'gateway', '.env'),
    resolve(repoRoot, 'services', 'gateway', '.env.local'),
    resolve(repoRoot, 'services', 'agent-runtime', '.env'),
    resolve(repoRoot, 'services', 'agent-runtime', '.env.local'),
    resolve(packageRoot, '.env'),
    resolve(packageRoot, '.env.local'),
  ];

  const seen = new Set();

  for (const envPath of candidates) {
    if (seen.has(envPath) || !existsSync(envPath)) continue;
    seen.add(envPath);

    const parsed = parseEnvFile(readFileSync(envPath, 'utf8'));
    for (const [key, value] of Object.entries(parsed)) {
      if (externallyProvidedEnvKeys.has(key)) continue;
      process.env[key] = value;
    }
  }
}

loadEnvFiles();

if (!process.env.DATABASE_URL) {
  console.error(
    'DATABASE_URL is not set. Update services/gateway/.env or services/agent-runtime/.env, ' +
    'for example: postgresql://your-local-user@localhost:5432/entclaw?schema=public'
  );
  process.exit(1);
}

const prismaBin = resolve(packageRoot, 'node_modules', '.bin', process.platform === 'win32' ? 'prisma.cmd' : 'prisma');
const args = process.argv.slice(2);

const child = spawn(prismaBin, args, {
  cwd: packageRoot,
  env: process.env,
  stdio: 'inherit',
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});

child.on('error', (error) => {
  console.error(error);
  process.exit(1);
});
