import { Navigate, Outlet, useLocation } from "react-router-dom";
import { OfflineScreen } from "../components/OfflineScreen";
import { ErrorNote, Spinner } from "../components/ui";
import { isNetworkError } from "../api/errors";
import { useMe } from "./useMe";

/** Everything below needs a session. `GET /api/auth/me` is the single source of truth. */
export function RequireAuth() {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) return <Spinner />;
  if (me.isError) {
    if (isNetworkError(me.error)) return <OfflineScreen onRetry={() => void me.refetch()} />;
    return <ErrorNote error={me.error} />;
  }
  if (me.data === null)
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname + location.search }}
      />
    );
  return <Outlet />;
}

/**
 * Hides admin UI from non-admins. This is a convenience only: every
 * /api/admin/* route enforces the role on the server.
 */
export function RequireAdmin() {
  const me = useMe();
  if (me.isPending) return <Spinner />;
  if (me.data?.role !== "admin") return <Navigate to="/" replace />;
  return <Outlet />;
}
