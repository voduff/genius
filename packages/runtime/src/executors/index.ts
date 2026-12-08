import type { Executor } from '../engine/types';
import { CHANNEL_EXECUTORS } from './channels';
import { DATA_EXECUTORS } from './data';
import { LOGIC_EXECUTORS } from './logic';
import { MEMBER_EXECUTORS } from './members';
import { MESSAGE_EXECUTORS } from './messages';
import { SERVER_EXECUTORS } from './server';

/** One executor per non-trigger catalog block, keyed by BlockDef.type. */
export const EXECUTORS: Record<string, Executor> = {
  ...MESSAGE_EXECUTORS,
  ...MEMBER_EXECUTORS,
  ...CHANNEL_EXECUTORS,
  ...SERVER_EXECUTORS,
  ...LOGIC_EXECUTORS,
  ...DATA_EXECUTORS,
};
