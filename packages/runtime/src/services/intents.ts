import { GatewayIntentBits, Partials } from 'discord.js';
import { getBlock, type RuntimeFlow } from '@genius/shared';

export const PRIVILEGED_INTENTS: Record<string, string> = {
  GuildMembers: 'Server Members Intent',
  GuildPresences: 'Presence Intent',
  MessageContent: 'Message Content Intent',
};

/** Intent names required by the enabled flows: Guilds + every block's `intents`. */
export function requiredIntentNames(flows: RuntimeFlow[]): string[] {
  const names = new Set<string>(['Guilds']);
  for (const flow of flows) {
    if (!flow.enabled) continue;
    for (const node of flow.graph?.nodes ?? []) {
      if (node.disabled) continue;
      for (const i of getBlock(node.type)?.intents ?? []) names.add(i);
    }
  }
  return [...names].filter((n) => n in GatewayIntentBits).sort();
}

export function intentBits(names: string[]): number {
  return names.reduce((acc, n) => acc | ((GatewayIntentBits as unknown as Record<string, number>)[n] ?? 0), 0);
}

export function partialsFor(names: string[]): Partials[] {
  const p = new Set<Partials>([Partials.Channel]);
  if (names.some((n) => n.includes('Reactions') || n.startsWith('DirectMessage') || n === 'GuildMessages')) {
    p.add(Partials.Message);
    p.add(Partials.Reaction);
    p.add(Partials.User);
  }
  if (names.includes('GuildMembers') || names.includes('GuildMessageReactions')) p.add(Partials.GuildMember);
  if (names.includes('GuildScheduledEvents')) p.add(Partials.GuildScheduledEvent);
  return [...p];
}

export function privilegedIn(names: string[]): string[] {
  return names.filter((n) => n in PRIVILEGED_INTENTS).map((n) => PRIVILEGED_INTENTS[n]);
}
