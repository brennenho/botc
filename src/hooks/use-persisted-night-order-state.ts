import {
  type PersistedStateCodec,
  usePersistedState,
} from "@/hooks/use-persisted-state";
import type { GameToken } from "@/lib/game-data/types";
import {
  checklistForNight,
  createDefaultNightOrderState,
  normalizeNightOrderState,
  settleNightReminders,
  type NightOrderState,
} from "@/lib/night-order-state";

const storagePrefix = "botc:night-order:";
const nightOrderCodec: PersistedStateCodec<NightOrderState> = {
  parse: (value) => normalizeNightOrderState(JSON.parse(value) as unknown),
  stringify: JSON.stringify,
};

export function usePersistedNightOrderState(
  gameCode: string,
  syncedTokens: readonly GameToken[] | undefined,
  nightNumber?: number,
) {
  const [state, setState] = usePersistedState(
    `${storagePrefix}${gameCode}`,
    createDefaultNightOrderState,
    nightOrderCodec,
  );
  if (state.pendingReminders && syncedTokens)
    setState(settleNightReminders(state, syncedTokens));
  return [checklistForNight(state, nightNumber), setState] as const;
}
