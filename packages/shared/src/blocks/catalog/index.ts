import type { BlockDef } from '../types';
import { TRIGGER_BLOCKS } from './triggers';
import { MESSAGE_BLOCKS } from './messages';
import { INTERACTION_BLOCKS } from './interactions';
import { MEMBER_BLOCKS } from './members';
import { ROLE_BLOCKS } from './roles';
import { CHANNEL_BLOCKS } from './channels';
import { SERVER_BLOCKS } from './server';
import { CONDITION_BLOCKS, LOGIC_BLOCKS } from './logic';
import { DATABASE_BLOCKS, HTTP_BLOCKS, MATH_BLOCKS, TEXT_BLOCKS, TIME_BLOCKS, VARIABLE_BLOCKS } from './data';

export { COMPARE_OPERATORS } from './logic';

export const CATALOG: BlockDef[] = [
  ...TRIGGER_BLOCKS,
  ...MESSAGE_BLOCKS,
  ...INTERACTION_BLOCKS,
  ...MEMBER_BLOCKS,
  ...ROLE_BLOCKS,
  ...CHANNEL_BLOCKS,
  ...SERVER_BLOCKS,
  ...CONDITION_BLOCKS,
  ...LOGIC_BLOCKS,
  ...VARIABLE_BLOCKS,
  ...DATABASE_BLOCKS,
  ...HTTP_BLOCKS,
  ...TEXT_BLOCKS,
  ...MATH_BLOCKS,
  ...TIME_BLOCKS,
];
