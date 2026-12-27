import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { CarteiraItem, MontarCarteiraFilters } from "../types";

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
