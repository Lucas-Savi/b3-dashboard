import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { ExperienciasParams } from "../types";

export function useExperienciasStatus() {
  return useQuery({
    queryKey: ["experiencias-status"],
    queryFn: api.getExperienciasStatus,
    refetchInterval: (query) => (query.state.data?.running ? 2000 : false),
  });
}

export function useRefreshExperiencias() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.refreshExperiencias,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["experiencias-status"] });
      // Ao terminar o download, recalcula as experiências
      const poll = setInterval(async () => {
        const status = await api.getExperienciasStatus();
        queryClient.setQueryData(["experiencias-status"], status);
        if (!status.running) {
          clearInterval(poll);
          queryClient.invalidateQueries({ queryKey: ["experiencias"] });
        }
      }, 2000);
    },
  });
}

export function useExperiencias(params: ExperienciasParams, enabled: boolean) {
  return useQuery({
    queryKey: ["experiencias", params],
    queryFn: () => api.getExperiencias(params),
    enabled,
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
}
