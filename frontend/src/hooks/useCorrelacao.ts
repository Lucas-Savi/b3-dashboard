import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { FrequenciaCorrelacao, LadoGoverno, MedidaGoverno } from "../types";

export function useCorrelacaoStatus() {
  return useQuery({
    queryKey: ["correlacao-status"],
    queryFn: api.getCorrelacaoStatus,
    refetchInterval: (query) => (query.state.data?.running ? 2000 : false),
  });
}

// As consultas abaixo dependem do histórico em cache; a chave inclui a data da última atualização
export function useSetores(atualizado: string | null) {
  return useQuery({
    queryKey: ["correlacao-setores", atualizado],
    queryFn: api.getSetores,
    enabled: atualizado !== null,
  });
}

export function useCorrelacao(
  base: string | null,
  frequencia: FrequenciaCorrelacao,
  anos: number | null,
  atualizado: string | null,
) {
  return useQuery({
    queryKey: ["correlacao", base, frequencia, anos, atualizado],
    queryFn: () => api.getCorrelacao(base as string, frequencia, anos),
    enabled: base !== null && atualizado !== null,
  });
}

export function useMatrizCorrelacao(frequencia: FrequenciaCorrelacao, anos: number | null, atualizado: string | null) {
  return useQuery({
    queryKey: ["correlacao-matriz", frequencia, anos, atualizado],
    queryFn: () => api.getMatrizCorrelacao(frequencia, anos),
    enabled: atualizado !== null,
  });
}

export function useParCorrelacao(
  base: string | null,
  alvo: string | null,
  frequencia: FrequenciaCorrelacao,
  anos: number | null,
  atualizado: string | null,
) {
  return useQuery({
    queryKey: ["correlacao-par", base, alvo, frequencia, anos, atualizado],
    queryFn: () => api.getParCorrelacao(base as string, alvo as string, frequencia, anos),
    enabled: base !== null && alvo !== null && atualizado !== null,
  });
}

export function useRefreshCorrelacao() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.triggerCorrelacaoRefresh,
    onSettled: () => {
      const poll = setInterval(async () => {
        const status = await api.getCorrelacaoStatus();
        queryClient.setQueryData(["correlacao-status"], status);
        if (!status.running) clearInterval(poll);
      }, 2000);
    },
  });
}

export function useGovernos(medida: MedidaGoverno, lados: Record<string, LadoGoverno>, atualizado: string | null) {
  return useQuery({
    queryKey: ["governos", medida, lados, atualizado],
    queryFn: () => api.getGovernos(medida, lados),
    enabled: atualizado !== null,
  });
}
