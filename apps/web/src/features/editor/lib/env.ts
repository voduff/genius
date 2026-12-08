import { createContext, useContext } from 'react';

export interface EditorEnv {
  botId: string;
  /** "Test server" used by channel/role pickers. */
  guildId: string | null;
  demo: boolean;
}

export const EditorEnvContext = createContext<EditorEnv>({ botId: '', guildId: null, demo: false });

export function useEditorEnv() {
  return useContext(EditorEnvContext);
}
