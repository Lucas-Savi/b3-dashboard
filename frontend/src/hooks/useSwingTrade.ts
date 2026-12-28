import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { SwingParams, SwingPrevisao, SwingTrade } from "../types";

export function useSwingStatus() {
  return useQuery({
    queryKey: ["swing-status"],
    queryFn: api.getSwingStatus,
    refetchInterval: (query) => (query.state.data?.running ? 2000 : false),
  });
}

export function useRefreshSwing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.refreshSwing,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["swing-status"] });
      // Ao terminar o download, recarrega o ranking
      const poll = setInterval(async () => {
        const status = await api.getSwingStatus();
        queryClient.setQueryData(["swing-status"], status);
        if (!status.running) {
          clearInterval(poll);
          queryClient.invalidateQueries({ queryKey: ["swing-ranking"] });
        }
      }, 2000);
    },
  });
}

export function useSwingRanking(params: SwingParams, trade: SwingTrade, enabled: boolean) {
  return useQuery({
    queryKey: ["swing-ranking", params, trade],
    queryFn: () => api.getSwingRanking(params, trade),
    enabled,
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
}

export function useSwingDetalhe(ticker: string, params: SwingParams) {
  return useQuery({
    queryKey: ["swing-detalhe", ticker, params],
    queryFn: () => api.getSwingDetalhe(ticker, params),
    staleTime: 5 * 60 * 1000,
  });
}

export function useAvaliarSwing() {
  return useMutation({
    mutationFn: ({ previsoes, top }: { previsoes: SwingPrevisao[]; top: number }) => api.avaliarSwing(previsoes, top),
  });
}

export function useSwingTeste() {
  return useMutation({ mutationFn: api.getSwingTeste });
}
