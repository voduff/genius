import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WORKER_EXIT_FATAL, type WorkerToParent } from '@genius/shared';
import { WORKER_ENTRY } from '../src/index';
import { tokenUserId } from '../src/bot';

function runWorker(token: string, timeoutMs = 75_000): Promise<{ code: number | null; messages: WorkerToParent[] }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'genius-worker-'));
  return new Promise((resolve, reject) => {
    const messages: WorkerToParent[] = [];
    const child = fork(WORKER_ENTRY, [], { execArgv: ['--import', 'tsx'], stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('worker did not exit in time'));
    }, timeoutMs);
    child.on('message', (m) => messages.push(m as WorkerToParent));
    child.on('exit', (code) => {
      clearTimeout(timer);
      fs.rmSync(dir, { recursive: true, force: true });
      resolve({ code, messages });
    });
    child.send({
      type: 'start',
      config: {
        botId: 'test',
        token,
        presence: { status: 'online', activityType: null, activityText: '' },
        flows: [],
        devGuildId: null,
        dbPath: path.join(dir, 'w.db'),
        allowPrivateHttp: false,
      },
    });
  });
}

test('token format check', () => {
  assert.equal(tokenUserId('nope'), null);
  assert.equal(tokenUserId(`${Buffer.from('123456789012345678').toString('base64')}.abc.def`), '123456789012345678');
});

test('worker: malformed token → status error + fatal exit (no network needed)', async () => {
  const { code, messages } = await runWorker('obviously-not-a-token');
  assert.equal(code, WORKER_EXIT_FATAL);
  const status = messages.filter((m) => m.type === 'status');
  assert.equal(status[0]?.type === 'status' && status[0].status, 'starting');
  const err = status.find((m) => m.type === 'status' && m.status === 'error');
  assert.ok(err && err.type === 'status' && /token/i.test(err.message ?? ''), JSON.stringify(messages));
});

test('worker: well-formed but invalid token → fatal (401) or non-fatal (no network)', async () => {
  const fake = `${Buffer.from('123456789012345678').toString('base64').replace(/=+$/, '')}.GabcDE.${'x'.repeat(38)}`;
  const { code, messages } = await runWorker(fake);
  const err = messages.find((m) => m.type === 'status' && m.status === 'error');
  assert.ok(err, JSON.stringify(messages));
  if (code === WORKER_EXIT_FATAL) assert.match((err as { message?: string }).message ?? '', /token/i);
  else assert.equal(code, 1, `network failure should be a retryable exit: ${JSON.stringify(err)}`);
});
