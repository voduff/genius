import type { BlockCategory } from './types';

/** Every known category (some may have no blocks; use CATEGORIES from ../index for the palette). */
export const ALL_CATEGORIES: BlockCategory[] = [
  { id: 'triggers', label: 'Triggers', icon: 'Zap', description: 'What starts a flow' },
  { id: 'messages', label: 'Messages', icon: 'MessageSquare' },
  { id: 'interactions', label: 'Interactions', icon: 'MousePointerClick' },
  { id: 'members', label: 'Members', icon: 'Users' },
  { id: 'roles', label: 'Roles', icon: 'Shield' },
  { id: 'channels', label: 'Channels', icon: 'Hash' },
  { id: 'threads', label: 'Threads', icon: 'MessagesSquare' },
  { id: 'voice', label: 'Voice', icon: 'Mic' },
  { id: 'server', label: 'Server', icon: 'Server' },
  { id: 'moderation', label: 'Moderation', icon: 'Gavel' },
  { id: 'webhooks', label: 'Webhooks', icon: 'Webhook' },
  { id: 'emojis', label: 'Emojis & Stickers', icon: 'Smile' },
  { id: 'events', label: 'Scheduled Events', icon: 'CalendarDays' },
  { id: 'invites', label: 'Invites', icon: 'Link' },
  { id: 'bot', label: 'Bot', icon: 'Bot' },
  { id: 'conditions', label: 'Conditions', icon: 'GitBranch' },
  { id: 'logic', label: 'Logic & Flow', icon: 'Workflow' },
  { id: 'variables', label: 'Variables', icon: 'Variable' },
  { id: 'database', label: 'Database', icon: 'Database' },
  { id: 'http', label: 'Web Requests', icon: 'Globe' },
  { id: 'text', label: 'Text', icon: 'Type' },
  { id: 'math', label: 'Math', icon: 'Calculator' },
  { id: 'time', label: 'Time', icon: 'Clock' },
  { id: 'utility', label: 'Utility', icon: 'Wrench' },
];
