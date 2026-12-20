import {
  ChevronDown,
  ChevronUp,
  Coins,
  Download,
  Info,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useDividendRanking, useRefreshScreener, useScreenerStatus } from "../hooks/useScreener";
import { formatBRL, formatNumber, formatPercent } from "../lib/formatters";
import type { DividendRankingEntry, DividendRankingFilters } from "../types";

type SortKey =
  | "posicao"
  | "nota"
  | "dy_base"
  | "dy_12m"
  | "recorrencia"
  | "estabilidade"
  | "pagamentos_12m"
  | "rentabilidade_5a"
  | "rentabilidade_anual_5a"
  | "pl"
  | "pvpa"
  | "margem_seguranca"
  | "price";
type SortDir = "asc" | "desc";

// Abre já filtrado pelas ações aprovadas por Graham
const DEFAULT_FILTERS: DividendRankingFilters = {
  apenas_graham: true,
  pl_max: null,
  dy_min: null,
  recorrencia_min: null,
  rentabilidade_5a_min: null,
  rentabilidade_anual_min: null,
};

// Ordenações rápidas; "Menor P/L" atende a busca por ações baratas dentro do ranking
const PRESETS: { label: string; key: SortKey; dir: SortDir }[] = [
  { label: "Melhor nota", key: "posicao", dir: "asc" },
  { label: "Menor P/L", key: "pl", dir: "asc" },
  { label: "Maior DY", key: "dy_base", dir: "desc" },
  { label: "Mais estável", key: "estabilidade", dir: "desc" },
  { label: "Maior alta 5A", key: "rentabilidade_5a", dir: "desc" },
  { label: "Maior média anual", key: "rentabilidade_anual_5a", dir: "desc" },
];

function NumberFilter({
  label,
  value,
  onChange,
  description,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  description: string;
}) {
  return (
    <div>
      <label className="block text-xs text-gray-400 mb-1">{label}</label>
      <input
        type="number"
        step="0.5"
        value={value ?? ""}
        placeholder="Sem filtro"
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          onChange(Number.isNaN(v) ? null : v);
        }}
        className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-1.5 text-sm text-white focus:outline-none focus:border-green-500"
      />
      <p className="text-xs text-gray-600 mt-0.5">{description}</p>
    </div>
  );
}

function pctColor(v: number | null): string | undefined {
  if (v === null) return "#6b7280";
  return v >= 0 ? "#4ade80" : "#f87171";
}

function ScoreBar({ value }: { value: number }) {
  const color = value >= 70 ? "bg-green-500" : value >= 40 ? "bg-yellow-500" : "bg-red-500";
  return (
    <div className="flex items-center gap-2">
      <div className="w-16 h-1.5 bg-gray-800 rounded-full overflow-hidden">
        <div className={`h-full ${color}`} style={{ width: `${Math.min(value, 100)}%` }} />
      </div>
      <span className="font-semibold text-white">{value.toFixed(2)}</span>
    </div>
  );
}

function exportCSV(data: DividendRankingEntry[]) {
  const headers = [
    "Posição", "Ticker", "Empresa", "Setor", "Preço", "Nota", "DY base %", "DY 12M %",
    "Recorrência %", "Anos com pagamento", "Estabilidade", "Pagamentos 12M",
    "Alta 5A %", "Média anual 5A %", "P/L", "P/VPA", "Margem Graham %", "Aprovado Graham",
  ];
  const rows = data.map((e) => [
    e.posicao,
    e.ticker,
    e.company_name ?? "",
    e.sector ?? "",
    e.price ?? "",
    e.nota,
    e.dy_base ?? "",
    e.dy_12m ?? "",
    e.recorrencia ?? "",
    e.anos_analisados ? `${e.anos_com_pagamento}/${e.anos_analisados}` : "",
    e.estabilidade ?? "",
    e.pagamentos_12m ?? "",
    e.rentabilidade_5a ?? "",
    e.rentabilidade_anual_5a ?? "",
    e.pl ?? "",
    e.pvpa ?? "",
    e.margem_seguranca ?? "",
    e.aprovado_graham ? "Sim" : "Não",
  ]);
  const csv = [headers, ...rows].map((r) => r.join(";")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "ranking-dividendos.csv";
  a.click();
  URL.revokeObjectURL(url);
}

export default function DividendRanking() {
  const [filters, setFilters] = useState<DividendRankingFilters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "posicao", dir: "asc" });

  const { data: status } = useScreenerStatus();
  const { data: entries = [], isLoading } = useDividendRanking(filters, status?.running ?? false);
  const refresh = useRefreshScreener();

  const sorted = useMemo(() => {
    return [...entries].sort((a, b) => {
      const av = a[sort.key];
      const bv = b[sort.key];
      // P/L negativo ou ausente vai para o fim ao buscar o menor P/L
      const invalid = (v: number | null) => v === null || (sort.key === "pl" && v <= 0);
      if (invalid(av)) return 1;
      if (invalid(bv)) return -1;
      return sort.dir === "asc" ? (av as number) - (bv as number) : (bv as number) - (av as number);
    });
  }, [entries, sort]);

  function toggleSort(key: SortKey) {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "pl" || key === "pvpa" || key === "posicao" ? "asc" : "desc" }
    );
  }

  function SortIcon({ col }: { col: SortKey }) {
    if (sort.key !== col) return <ChevronDown className="w-3 h-3 opacity-30 inline ml-1" />;
    return sort.dir === "desc"
      ? <ChevronDown className="w-3 h-3 text-green-400 inline ml-1" />
      : <ChevronUp className="w-3 h-3 text-green-400 inline ml-1" />;
  }

  const isRefreshing = status?.running || refresh.isPending;
  const lastUpdated = status?.last_updated
    ? new Date(status.last_updated + "Z").toLocaleString("pt-BR")
    : null;
  // Cache antigo, de antes do ranking existir, não tem recorrência nem estabilidade
  const missingMetrics =
    !isLoading && entries.length > 0 && entries.every((e) => e.recorrencia === null);

  const thClass = "px-3 py-2 text-left text-xs font-medium text-gray-400 uppercase tracking-wide cursor-pointer hover:text-white select-none whitespace-nowrap";
  const tdClass = "px-3 py-2 text-sm text-gray-300 whitespace-nowrap";

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <Coins className="w-6 h-6 text-green-400" />
            <h1 className="text-2xl font-bold text-white">Ranking de Dividendos</h1>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            {lastUpdated ? `Dados do screener de ${lastUpdated}` : "Nenhum dado em cache ainda"}
          </p>
        </div>
        <button
          onClick={() => refresh.mutate()}
          disabled={isRefreshing}
          className="flex items-center gap-2 bg-green-700 hover:bg-green-600 disabled:opacity-60 text-white text-sm px-4 py-2 rounded-lg transition-colors font-medium"
        >
          {isRefreshing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {status?.running ? `Atualizando... ${status.processed}/${status.total}` : "Iniciando..."}
            </>
          ) : (
            <>
              <RefreshCw className="w-4 h-4" />
              Atualizar Dados
            </>
          )}
        </button>
      </div>

      <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 text-sm text-gray-400 flex gap-3">
        <Info className="w-5 h-5 text-green-400 shrink-0 mt-0.5" />
        <p>
          A <strong className="text-gray-200">nota</strong> (0 a 100) é a média de três partes:{" "}
          <strong className="text-gray-200">DY</strong> (DY médio de 5 anos, ou DY 12M se não houver 5 anos; 12% ou
          mais vale 100), <strong className="text-gray-200">recorrência</strong> (% dos últimos 10 anos completos com
          provento) e <strong className="text-gray-200">estabilidade</strong> (100 × (1 − variação dos proventos por
          ação ano a ano)). No empate, vence o menor P/L. <strong className="text-gray-200">Alta 5A</strong> e{" "}
          <strong className="text-gray-200">média anual</strong> medem só a valorização do preço nos últimos 5 anos,
          sem os proventos, e não entram na nota.
        </p>
      </div>

      <div className="flex gap-6 items-start">
        <aside className="w-64 shrink-0 bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white">Filtros</h2>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.apenas_graham}
              onChange={(e) => setFilters((f) => ({ ...f, apenas_graham: e.target.checked }))}
              className="w-4 h-4 accent-green-500"
            />
            <span className="text-sm text-gray-300">Apenas aprovadas por Graham</span>
          </label>

          <NumberFilter
            label="P/L máximo"
            value={filters.pl_max}
            onChange={(v) => setFilters((f) => ({ ...f, pl_max: v }))}
            description="Graham: ≤ 15"
          />
          <NumberFilter
            label="DY mínimo (%)"
            value={filters.dy_min}
            onChange={(v) => setFilters((f) => ({ ...f, dy_min: v }))}
            description="Sobre o DY base (5 anos ou 12M)"
          />
          <NumberFilter
            label="Recorrência mínima (%)"
            value={filters.recorrencia_min}
            onChange={(v) => setFilters((f) => ({ ...f, recorrencia_min: v }))}
            description="100% = pagou em todos os últimos 10 anos"
          />
          <NumberFilter
            label="Alta em 5 anos mínima (%)"
            value={filters.rentabilidade_5a_min}
            onChange={(v) => setFilters((f) => ({ ...f, rentabilidade_5a_min: v }))}
            description="Quanto o preço subiu em 5 anos (sem proventos)"
          />
          <NumberFilter
            label="Média anual mínima (%)"
            value={filters.rentabilidade_anual_min}
            onChange={(v) => setFilters((f) => ({ ...f, rentabilidade_anual_min: v }))}
            description="Alta média por ano nos últimos 5 anos (composta)"
          />

          <div>
            <p className="text-xs text-gray-400 mb-2">Ordenar por</p>
            <div className="grid grid-cols-2 gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  onClick={() => setSort({ key: p.key, dir: p.dir })}
                  className={`text-xs px-2 py-1.5 rounded border transition-colors ${
                    sort.key === p.key && sort.dir === p.dir
                      ? "bg-green-700 border-green-600 text-white"
                      : "border-gray-700 text-gray-400 hover:text-white"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={() => setFilters(DEFAULT_FILTERS)}
            className="w-full text-xs text-gray-500 hover:text-gray-300 transition-colors py-1"
          >
            Restaurar filtros
          </button>
        </aside>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm text-gray-500">
              {isLoading ? "Carregando..." : `${sorted.length} ${sorted.length === 1 ? "ação" : "ações"}`}
            </span>
            {sorted.length > 0 && (
              <button
                onClick={() => exportCSV(sorted)}
                className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-white transition-colors"
              >
                <Download className="w-4 h-4" />
                Exportar CSV
              </button>
            )}
          </div>

          {missingMetrics && (
            <div className="mb-3 bg-yellow-950 border border-yellow-800 rounded-lg p-3 text-sm text-yellow-300">
              O cache é de antes do ranking e não tem recorrência nem estabilidade. Clique em{" "}
              <strong>Atualizar Dados</strong> para recalcular.
            </div>
          )}

          {status?.cached_count === 0 && !isRefreshing && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-12 text-center text-gray-500">
              Nenhum dado em cache. Clique em <strong className="text-gray-400">Atualizar Dados</strong> para buscar
              todas as ações da B3 (pode levar alguns minutos).
            </div>
          )}

          {!isLoading && sorted.length === 0 && (status?.cached_count ?? 0) > 0 && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-8 text-center text-gray-500">
              Nenhuma pagadora de dividendos atende os filtros.
              {filters.apenas_graham && " Tente desmarcar \"Apenas aprovadas por Graham\"."}
            </div>
          )}

          {sorted.length > 0 && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="border-b border-gray-800">
                    <tr>
                      <th className={thClass} onClick={() => toggleSort("posicao")}>
                        # <SortIcon col="posicao" />
                      </th>
                      <th className={thClass}>Ticker</th>
                      <th className={`${thClass} hidden md:table-cell`}>Empresa</th>
                      <th className={thClass} onClick={() => toggleSort("nota")}>
                        Nota <SortIcon col="nota" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("dy_base")}>
                        DY base <SortIcon col="dy_base" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("dy_12m")}>
                        DY 12M <SortIcon col="dy_12m" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("recorrencia")}>
                        Recorrência <SortIcon col="recorrencia" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("estabilidade")}>
                        Estabilidade <SortIcon col="estabilidade" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("pagamentos_12m")}>
                        Pgtos 12M <SortIcon col="pagamentos_12m" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("rentabilidade_5a")}>
                        Alta 5A <SortIcon col="rentabilidade_5a" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("rentabilidade_anual_5a")}>
                        Média anual <SortIcon col="rentabilidade_anual_5a" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("pl")}>
                        P/L <SortIcon col="pl" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("pvpa")}>
                        P/VPA <SortIcon col="pvpa" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("margem_seguranca")}>
                        Margem <SortIcon col="margem_seguranca" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("price")}>
                        Preço <SortIcon col="price" />
                      </th>
                      <th className={thClass}>Graham</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800">
                    {sorted.map((e) => (
                      <tr key={e.ticker} className="hover:bg-gray-800/50 transition-colors">
                        <td className={`${tdClass} text-gray-500`}>{e.posicao}</td>
                        <td className={tdClass}>
                          <Link to={`/acao/${e.ticker}`} className="font-bold text-green-400 hover:text-green-300">
                            {e.ticker}
                          </Link>
                        </td>
                        <td className={`${tdClass} hidden md:table-cell text-gray-400 max-w-[180px] truncate`}>
                          {e.company_name ?? "—"}
                        </td>
                        <td className={tdClass}><ScoreBar value={e.nota} /></td>
                        <td className={`${tdClass} font-medium text-white`}>{formatPercent(e.dy_base)}</td>
                        <td className={tdClass}>{formatPercent(e.dy_12m)}</td>
                        <td className={tdClass}>
                          {formatPercent(e.recorrencia)}
                          {e.anos_analisados ? (
                            <span className="text-xs text-gray-600 ml-1">
                              ({e.anos_com_pagamento}/{e.anos_analisados})
                            </span>
                          ) : null}
                        </td>
                        <td className={tdClass}>{formatNumber(e.estabilidade)}</td>
                        <td className={tdClass}>{e.pagamentos_12m ?? "—"}</td>
                        <td className={tdClass} style={{ color: pctColor(e.rentabilidade_5a) }}>
                          {formatPercent(e.rentabilidade_5a)}
                        </td>
                        <td className={tdClass} style={{ color: pctColor(e.rentabilidade_anual_5a) }}>
                          {formatPercent(e.rentabilidade_anual_5a)}
                        </td>
                        <td className={tdClass}>{formatNumber(e.pl)}</td>
                        <td className={tdClass}>{formatNumber(e.pvpa)}</td>
                        <td className={tdClass} style={{
                          color: e.margem_seguranca === null ? "#6b7280"
                            : e.margem_seguranca > 0 ? "#4ade80" : "#f87171",
                        }}>
                          {formatPercent(e.margem_seguranca)}
                        </td>
                        <td className={tdClass}>{formatBRL(e.price)}</td>
                        <td className={tdClass}>
                          {e.aprovado_graham ? (
                            <span className="bg-green-900 text-green-300 text-xs px-2 py-0.5 rounded-full font-medium">
                              Aprovado
                            </span>
                          ) : (
                            <span className="bg-gray-800 text-gray-500 text-xs px-2 py-0.5 rounded-full">
                              Reprovado
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
