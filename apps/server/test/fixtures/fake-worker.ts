/**
 * Fake bot worker speaking the ipc.ts protocol, for supervisor tests.
 * Behaviour is chosen by the token prefix: "ok.*" (default), "crash.*" (exits 1 shortly after running),
 * "fatal.*" (reports an error and exits WORKER_EXIT_FATAL), "hang.*" (ignores stop).
 */
import type { ParentToWorker, WorkerToParent } from '@genius/shared';

const send = (m: WorkerToParent) => process.send?.(m);
let mode = 'ok';
let executions = 0;
let statsTimer: NodeJS.Timeout | null = null;
const startedAt = Date.now();

function sendStats() {
  executions += 1;
  send({
    type: 'stats',
    stats: { uptimeMs: Date.now() - startedAt, guildCount: 3, userCount: 42, pingMs: 25, executions, errors: executions > 2 ? 1 : 0, commandsRegistered: 2 },
  });
}

process.on('message', (msg: ParentToWorker) => {
  switch (msg.type) {
    case 'start': {
      mode = msg.config.token.split('.')[0] || 'ok';
      send({ type: 'status', status: 'starting' });
      setTimeout(() => {
        if (mode === 'fatal') {
          send({ type: 'status', status: 'error', message: 'Invalid token (fake)' });
          setTimeout(() => process.exit(78), 10);
          return;
        }
        send({
          type: 'status',
          status: 'running',
          botUser: { id: '999', username: 'FakeBot', avatarUrl: null, applicationId: '999' },
        });
        send({
          type: 'log',
          entry: { ts: Date.now(), level: 'info', message: `fake worker running with ${msg.config.flows.length} flows; private=${msg.config.allowPrivateHttp}; db=${msg.config.dbPath.endsWith('genius.db')}` },
        });
        if (process.env.GENIUS_SECRET) send({ type: 'log', entry: { ts: Date.now(), level: 'error', message: 'secret leaked to worker' } });
        sendStats();
        statsTimer = setInterval(sendStats, 100);
        if (mode === 'crash') {
          setTimeout(() => {
            console.error('fake crash: boom');
            process.exit(1);
          }, 150);
        }
      }, 30);
      break;
    }
    case 'update':
      send({
        type: 'log',
        entry: { ts: Date.now(), level: 'info', message: `update received: ${msg.flows.length} flows [${msg.flows.map((f) => f.name).join(',')}] presence=${msg.presence.status}` },
      });
      break;
    case 'stop':
      if (mode === 'hang') return;
      if (statsTimer) clearInterval(statsTimer);
      send({ type: 'status', status: 'stopped' });
      setTimeout(() => process.exit(0), 10);
      break;
  }
});

process.on('disconnect', () => {
  if (mode !== 'hang') process.exit(0);
});
