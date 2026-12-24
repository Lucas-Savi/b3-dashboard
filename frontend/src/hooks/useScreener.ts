import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { DividendRankingFilters, PerfilGraham, RetornoRealFilters, ScreenerFilters } from "../types";

export function useScreenerStatus() {
  return useQuery({
    queryKey: ["screener-status"],
    queryFn: api.getScreenerStatus,
    refetchInterval: (query) => (query.state.data?.running ? 2000 : false),
  });
}

// Enquanto a atualização roda, a tabela é recarregada para mostrar as ações já computadas
export function useScreener(filters: Partial<ScreenerFilters>, running = false) {
  return useQuery({
    queryKey: ["screener", filters],
    queryFn: () => api.getScreener(filters),
    staleTime: 0,
    refetchInterval: running ? 5000 : false,
  });
}

// O ranking usa o mesmo cache do screener; recarrega enquanto a atualização roda
export function useDividendRanking(filters: DividendRankingFilters, running = false) {
  return useQuery({
    queryKey: ["ranking-dividendos", filters],
    queryFn: () => api.getDividendRanking(filters),
    staleTime: 0,
    refetchInterval: running ? 5000 : false,
  });
}

// Ranking de retorno real; usa o cache do screener e recarrega enquanto a atualização roda
export function useRetornoReal(filters: RetornoRealFilters, running = false) {
  return useQuery({
    queryKey: ["retorno-real", filters],
    queryFn: () => api.getRetornoReal(filters),
    staleTime: 0,
    refetchInterval: running ? 5000 : false,
  });
}

export function useInvestidorInteligente(perfil: PerfilGraham, receitaMin: number, running = false) {
  return useQuery({
    queryKey: ["investidor-inteligente", perfil, receitaMin],
    queryFn: () => api.getInvestidorInteligente(perfil, receitaMin),
    staleTime: 0,
    refetchInterval: running ? 5000 : false,
  });
}

export function useRefreshScreener() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.triggerScreenerRefresh,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["screener-status"] });
    },
    onSettled: () => {
      const poll = setInterval(async () => {
        const status = await api.getScreenerStatus();
        queryClient.setQueryData(["screener-status"], status);
        if (!status.running) {
          clearInterval(poll);
          queryClient.invalidateQueries({ queryKey: ["screener"] });
          queryClient.invalidateQueries({ queryKey: ["investidor-inteligente"] });
          queryClient.invalidateQueries({ queryKey: ["ranking-dividendos"] });
          queryClient.invalidateQueries({ queryKey: ["retorno-real"] });
        }
      }, 2000);
    },
  });
}
