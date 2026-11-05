import { useSyncExternalStore } from "react";

let needRefresh = false;
let applyUpdate: (() => void) | null = null;
const listeners = new Set<() => void>();

export function announceUpdate(apply: () => void): void {
  needRefresh = true;
  applyUpdate = apply;
  for (const listener of listeners) listener();
}

export function useNeedRefresh(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => needRefresh,
    () => false,
  );
}

export function reloadForUpdate(): void {
  applyUpdate?.();
}
