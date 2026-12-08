import { createContext, useContext } from 'react';
import type { VarItem } from '../lib/variables';

export interface FieldEnv {
  botId?: string;
  /** Guild chosen in the editor's "Test server" selector (for channel/role pickers). */
  guildId: string | null;
  /** Variables available to the node being edited (computed lazily). */
  getVariables: () => VarItem[];
}

export const FieldEnvContext = createContext<FieldEnv>({ guildId: null, getVariables: () => [] });

export function useFieldEnv() {
  return useContext(FieldEnvContext);
}
