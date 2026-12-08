import { readFileSync } from 'node:fs';

/** Resident memory of a process in MB (Linux /proc), or null when unavailable. */
export function processMemoryMb(pid: number | undefined): number | null {
  if (!pid || process.platform !== 'linux') return null;
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8');
    const m = /VmRSS:\s+(\d+)\s+kB/.exec(status);
    return m ? Math.round((Number(m[1]) / 1024) * 10) / 10 : null;
  } catch {
    return null;
  }
}
