import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { AportesRequest, CarteiraItem, MontarCarteiraFilters, MonteCarloRankingParams } from "../types";

export function useAnalisarCarteira(
  itens: CarteiraItem[],
  anos: number,
  valor: number | null,
  horizonte: number,
  inflacao: number | null,
  semente: number,
) {
  return useQuery({
    queryKey: ["carteira-analisar", itens, anos, valor, horizonte, inflacao, semente],
    queryFn: () => api.analisarCarteira(itens, anos, valor, horizonte, inflacao, semente),
    enabled: itens.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

export function useMontarCarteira(filters: MontarCarteiraFilters) {
  return useQuery({
    queryKey: ["carteira-montar", filters],
    queryFn: () => api.montarCarteira(filters),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

export function useAportes(req: AportesRequest) {
  return useQuery({
    queryKey: ["carteira-aportes", req],
    queryFn: () => api.simularAportes(req),
    enabled: req.itens.length > 0 && req.aporte_mensal > 0,
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

/** Melhor distribuição do aporte entre as ações (sob demanda, pelo botão). */
export function useOtimizarAportes() {
  return useMutation({ mutationFn: (req: AportesRequest) => api.otimizarAportes(req) });
}

export function useMonteCarloRanking(params: MonteCarloRankingParams) {
  return useQuery({
    queryKey: ["monte-carlo-ranking", params],
    queryFn: () => api.getMonteCarloRanking(params),
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
}
