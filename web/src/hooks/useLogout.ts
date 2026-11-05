import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { authApi, qk } from "../api/endpoints";

export function useLogout() {
  const client = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: authApi.logout,
    // Only clear the client after the server has actually ended the session.
    // If the request fails, the user stays logged in and sees the error.
    onSuccess: () => {
      // Drop every cached answer of the previous user, then go to the login form.
      client.clear();
      client.setQueryData(qk.me, null);
      navigate("/login", { replace: true });
    },
  });
}
