import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { setApiFailed } from "./api/status";
import { ApiError, isNetworkError, isRetryable } from "./api/errors";
import { qk } from "./api/endpoints";

function noteFailure(error: unknown): void {
  if (isNetworkError(error)) setApiFailed(true);
  // The session ended while the page was open: the route guard sends the user to /login.
  if (error instanceof ApiError && error.kind === "unauthorized") {
    queryClient.setQueryData(qk.me, null);
  }
}

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: noteFailure,
    onSuccess: () => setApiFailed(false),
  }),
  mutationCache: new MutationCache({
    onError: noteFailure,
    onSuccess: () => setApiFailed(false),
  }),
  defaultOptions: {
    // "always": attempt the request even when navigator.onLine is false, so the
    // failure surfaces as a network ApiError (offline screen) instead of a query
    // stuck in "paused".
    mutations: { networkMode: "always" },
    queries: {
      networkMode: "always",
      staleTime: 15_000,
      retry: (count, error) => count < 2 && isRetryable(error),
    },
  },
});
