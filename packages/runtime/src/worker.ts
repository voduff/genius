/**
 * Child-process entry for one hosted bot. Speaks the protocol in @genius/shared/ipc.ts over the
 * fork IPC channel. Forked by apps/server with execArgv ['--import', 'tsx'].
 */
import { WORKER_EXIT_FATAL, type LogEntry, type ParentToWorker, type WorkerToParent } from '@genius/shared';
import { BotRuntime, FatalStartError } from './bot';

let runtime: BotRuntime | null = null;
let exiting = false;

function send(msg: WorkerToParent): Promise<void> {
  return new Promise((resolve) => {
    if (!process.send || !process.connected) return resolve();
    try {
      process.send(msg, undefined, {}, () => resolve());
    } catch {
      resolve();
    }
  });
}

function log(level: LogEntry['level'], message: string) {
  void send({ type: 'log', entry: { ts: Date.now(), level, message } });
}

async function exit(code: number) {
  if (exiting) return;
  exiting = true;
  try {
    await Promise.race([runtime?.stop(), new Promise((r) => setTimeout(r, 3000))]);
  } catch {
    /* ignore */
  }
  // give the IPC channel a moment to flush
  setTimeout(() => process.exit(code), 50).unref();
}

async function fail(err: unknown) {
  const fatal = err instanceof FatalStartError;
  const message = (err as Error)?.message ?? String(err);
  await send({ type: 'log', entry: { ts: Date.now(), level: 'error', message } });
  await send({ type: 'status', status: 'error', message });
  await exit(fatal ? WORKER_EXIT_FATAL : 1);
}

async function handle(msg: ParentToWorker) {
  switch (msg?.type) {
    case 'start': {
      if (runtime) return log('warn', 'Worker already started; ignoring duplicate start.');
      runtime = new BotRuntime(msg.config, {
        log: (entry) => void send({ type: 'log', entry }),
        status: (status, message, botUser) => void send({ type: 'status', status, ...(message ? { message } : {}), ...(botUser ? { botUser } : {}) }),
        stats: (stats) => void send({ type: 'stats', stats }),
      });
      runtime.onFatal = (err) => void fail(err);
      try {
        await runtime.start();
      } catch (e) {
        await fail(e);
      }
      return;
    }
    case 'update': {
      if (!runtime) return log('warn', 'Received update before start; ignoring.');
      try {
        await runtime.update(msg.flows ?? [], msg.presence, msg.devGuildId ?? null);
      } catch (e) {
        log('error', `Failed to apply update: ${(e as Error).message}`);
      }
      return;
    }
    case 'stop': {
      if (exiting) return;
      exiting = true;
      try {
        await Promise.race([runtime?.stop(), new Promise((r) => setTimeout(r, 5000))]);
      } catch {
        /* ignore */
      }
      await send({ type: 'status', status: 'stopped' });
      setTimeout(() => process.exit(0), 50).unref();
      return;
    }
  }
}

process.on('message', (msg) => {
  void handle(msg as ParentToWorker).catch((e) => log('error', `Worker error: ${(e as Error).message}`));
});

// Parent died / channel closed → shut down.
process.on('disconnect', () => {
  void exit(0);
});

process.on('unhandledRejection', (reason) => {
  log('error', `Unhandled rejection: ${(reason as Error)?.stack ?? String(reason)}`);
});

process.on('uncaughtException', (err) => {
  log('error', `Uncaught exception: ${err.stack ?? err.message}`);
});

process.on('SIGTERM', () => void exit(0));
process.on('SIGINT', () => void exit(0));

if (!process.send) {
  // eslint-disable-next-line no-console
  console.error('genius worker: must be started with child_process.fork (no IPC channel).');
  process.exit(1);
}
