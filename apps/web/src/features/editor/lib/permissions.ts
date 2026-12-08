/** Every discord.js PermissionFlagsBits key, grouped for the picker. */
export const PERMISSION_GROUPS: { label: string; perms: string[] }[] = [
  {
    label: 'General',
    perms: ['Administrator', 'ViewChannel', 'ManageChannels', 'ManageRoles', 'ManageGuild', 'ViewAuditLog', 'ViewGuildInsights', 'ManageWebhooks', 'ManageGuildExpressions', 'ManageEmojisAndStickers', 'CreateGuildExpressions', 'ViewCreatorMonetizationAnalytics'],
  },
  {
    label: 'Membership',
    perms: ['CreateInstantInvite', 'ChangeNickname', 'ManageNicknames', 'KickMembers', 'BanMembers', 'ModerateMembers'],
  },
  {
    label: 'Text',
    perms: [
      'SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'CreatePrivateThreads', 'EmbedLinks', 'AttachFiles', 'AddReactions',
      'UseExternalEmojis', 'UseExternalStickers', 'MentionEveryone', 'ManageMessages', 'PinMessages', 'BypassSlowmode', 'ManageThreads', 'ReadMessageHistory',
      'SendTTSMessages', 'SendVoiceMessages', 'SendPolls', 'UseApplicationCommands', 'UseExternalApps',
    ],
  },
  {
    label: 'Voice',
    perms: ['Connect', 'Speak', 'Stream', 'UseVAD', 'PrioritySpeaker', 'MuteMembers', 'DeafenMembers', 'MoveMembers', 'UseSoundboard', 'UseExternalSounds', 'UseEmbeddedActivities', 'RequestToSpeak'],
  },
  {
    label: 'Events',
    perms: ['ManageEvents', 'CreateEvents'],
  },
];

export const ALL_PERMISSIONS: string[] = PERMISSION_GROUPS.flatMap((g) => g.perms);

/** "ManageMessages" → "Manage Messages" */
export function humanizePermission(p: string): string {
  return p
    .replace(/VAD$/, ' Voice Activity')
    .replace(/TTS/, 'TTS ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}
