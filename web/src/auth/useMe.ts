import { useQuery } from "@tanstack/react-query";
import { authApi, qk } from "../api/endpoints";

export function useMe() {
  return useQuery({
    queryKey: qk.me,
    queryFn: authApi.me,
    staleTime: 5 * 60_000,
    retry: false,
  });
}
