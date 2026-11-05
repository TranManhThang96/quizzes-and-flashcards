import { useSyncExternalStore } from "react";

/** True after the latest API call failed at the network level. */
let failed = false;
const listeners = new Set<() => void>();

export function setApiFailed(value: boolean): void {
  if (failed === value) return;
  failed = value;
  for (const listener of listeners) listener();
}

export function useApiFailed(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => failed,
    () => false,
  );
}
