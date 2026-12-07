import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function readEnvPort() {
  if (process.env.PORT && /^\d+$/.test(process.env.PORT)) {
    return Number(process.env.PORT);
  }
  const envPath = resolve(rootDir, '.env');
  if (!existsSync(envPath)) return 3000;
  const match = readFileSync(envPath, 'utf8').match(/^\s*PORT\s*=\s*["']?(\d+)["']?\s*(?:#.*)?$/m);
  return match ? Number(match[1]) : 3000;
}

function getListeningPids(port) {
  const selfPids = new Set([process.pid, process.ppid]);
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('cmd', ['/c', `netstat -ano -p tcp | findstr :${port}`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const pids = out
        .split(/\r?\n/)
        .filter((line) => line.includes('LISTENING'))
        .map((line) => Number(line.trim().split(/\s+/).pop()))
        .filter((pid) => Number.isInteger(pid) && pid > 0 && !selfPids.has(pid));
      return [...new Set(pids)];
    }

    const out = execFileSync('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const pids = out
      .split(/\r?\n/)
      .map((s) => Number(s.trim()))
      .filter((pid) => Number.isInteger(pid) && pid > 0 && !selfPids.has(pid));
    return [...new Set(pids)];
  } catch {
    return [];
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function killPort(port) {
  const pids = getListeningPids(port);
  if (pids.length === 0) return;

  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Process may have already exited.
    }
  }

  const deadline = Date.now() + 1000;
  let remaining = pids.filter(isAlive);
  while (remaining.length > 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
    remaining = remaining.filter(isAlive);
  }

  for (const pid of remaining) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Process may have already exited.
    }
  }

  console.log(`Killed process(es) on port ${port}: ${pids.join(', ')}`);
}

const cliPorts = process.argv
  .slice(2)
  .map((arg) => Number(arg))
  .filter((port) => Number.isInteger(port) && port > 0);

const ports = cliPorts.length > 0 ? [...new Set(cliPorts)] : [...new Set([readEnvPort(), 5173])];

await Promise.all(ports.map(killPort));
