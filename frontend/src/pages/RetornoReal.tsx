import { ChevronDown, ChevronRight, ChevronUp, Download, Info, Loader2, RefreshCw, Scale } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useRefreshScreener, useRetornoReal, useScreenerStatus } from "../hooks/useScreener";
import { formatNumber, formatPercent } from "../lib/formatters";
import type { RetornoRealEntry, RetornoRealFilters } from "../types";

type SortKey =
  | "posicao"
  | "anos"
  | "valorizacao_anual"
  | "dividendos_anual"
  | "retorno_total_anual"
  | "inflacao_anual"
  | "retorno_real_anual"
  | "retorno_real_acumulado"
  | "pl";
type SortDir = "asc" | "desc";

const DEFAULT_FILTERS: RetornoRealFilters = {
  anos: 10,
  apenas_graham: false,
  periodo_completo: true,
  real_min: null,
  dividendos_min: null,
};

const PERIODOS = [5, 10, 15, 20];

function invalido(key: SortKey, v: number | null): boolean {
  return v === null || (key === "pl" && v <= 0);
}

function compara(key: SortKey, dir: SortDir, a: RetornoRealEntry, b: RetornoRealEntry): number {
  const av = a[key];
  const bv = b[key];
  if (invalido(key, av)) return invalido(key, bv) ? 0 : 1;
  if (invalido(key, bv)) return -1;
  return dir === "asc" ? (av as number) - (bv as number) : (bv as number) - (av as number);
}

function pctColor(v: number | null): string | undefined {
  if (v === null) return "#6b7280";
  return v >= 0 ? "#4ade80" : "#f87171";
}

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

function exportCSV(data: RetornoRealEntry[]) {
  const headers = [
    "Posição", "Ticker", "Empresa", "Setor", "Período", "Anos", "Valorização a.a. %", "Dividendos a.a. %",
    "Retorno total a.a. %", "Inflação a.a. %", "Retorno real a.a. %", "Total acumulado %", "Real acumulado %",
    "P/L", "Aprovado Graham",
  ];
  const rows = data.map((e) => [
    e.posicao,
    e.ticker,
    e.company_name ?? "",
    e.sector ?? "",
    `${e.ano_inicio}-${e.ano_fim}`,
    e.anos,
    e.valorizacao_anual,
    e.dividendos_anual,
    e.retorno_total_anual,
    e.inflacao_anual,
    e.retorno_real_anual,
    e.retorno_total_acumulado,
    e.retorno_real_acumulado,
    e.pl ?? "",
    e.aprovado_graham ? "Sim" : "Não",
  ]);
  const csv = [headers, ...rows].map((r) => r.join(";")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "ranking-retorno-real.csv";
  a.click();
  URL.revokeObjectURL(url);
}

function HistoricoAnual({ e }: { e: RetornoRealEntry }) {
  const th = "px-3 py-1.5 text-left text-xs font-medium text-gray-500";
  const td = "px-3 py-1.5 text-xs whitespace-nowrap";
  return (
    <div className="px-4 py-3 bg-gray-950/60">
      <p className="text-xs text-gray-500 mb-2">
        Ano a ano: dividendos = proventos pagos no ano ÷ preço no fim do ano anterior; real = (1 + total) ÷ (1 +
        IPCA) − 1.
      </p>
      <table className="text-gray-300">
        <thead>
          <tr>
            <th className={th}>Ano</th>
            <th className={th}>Valorização</th>
            <th className={th}>Dividendos</th>
            <th className={th}>Total</th>
            <th className={th}>IPCA</th>
            <th className={th}>Real</th>
          </tr>
        </thead>
        <tbody>
          {e.historico.map((h) => (
            <tr key={h.ano}>
              <td className={`${td} text-gray-400`}>{h.ano}</td>
              <td className={td} style={{ color: pctColor(h.valorizacao) }}>{formatPercent(h.valorizacao)}</td>
              <td className={td}>{formatPercent(h.dividendos)}</td>
              <td className={td} style={{ color: pctColor(h.total) }}>{formatPercent(h.total)}</td>
              <td className={`${td} text-gray-400`}>{formatPercent(h.ipca)}</td>
              <td className={`${td} font-medium`} style={{ color: pctColor(h.real) }}>{formatPercent(h.real)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function RetornoReal() {
  const [filters, setFilters] = useState<RetornoRealFilters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "posicao", dir: "asc" });
  const [aberta, setAberta] = useState<string | null>(null);

  const { data: status } = useScreenerStatus();
  const { data, isLoading } = useRetornoReal(filters, status?.running ?? false);
  const refresh = useRefreshScreener();

  const entries = data?.itens ?? [];
  const sorted = useMemo(
    () => [...entries].sort((a, b) => compara(sort.key, sort.dir, a, b) || a.posicao - b.posicao),
    [entries, sort],
  );

  function toggleSort(key: SortKey) {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "posicao" || key === "pl" || key === "inflacao_anual" ? "asc" : "desc" },
    );
  }

  function SortIcon({ col }: { col: SortKey }) {
    if (sort.key !== col) return <ChevronDown className="w-3 h-3 opacity-30 inline ml-1" />;
    return sort.dir === "desc"
      ? <ChevronDown className="w-3 h-3 text-green-400 inline ml-1" />
      : <ChevronUp className="w-3 h-3 text-green-400 inline ml-1" />;
  }

  const isRefreshing = status?.running || refresh.isPending;
  const lastUpdated = status?.last_updated ? new Date(status.last_updated + "Z").toLocaleString("pt-BR") : null;
  // Cache de antes desta aba: as ações não têm os retornos ano a ano
  const cacheAntigo = !isLoading && (status?.cached_count ?? 0) > 0 && data?.com_historico === 0;
  const inflacaoMedia = data && data.inflacao.length > 0
    ? (Math.pow(data.inflacao.reduce((f, i) => f * (1 + i.ipca / 100), 1), 1 / data.inflacao.length) - 1) * 100
    : null;

  const thClass = "px-3 py-2 text-left text-xs font-medium text-gray-400 uppercase tracking-wide cursor-pointer hover:text-white select-none whitespace-nowrap";
  const tdClass = "px-3 py-2 text-sm text-gray-300 whitespace-nowrap";

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <Scale className="w-6 h-6 text-green-400" />
            <h1 className="text-2xl font-bold text-white">Retorno Real</h1>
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
        <div className="space-y-1">
          <p>
            Em cada ano completo: <strong className="text-gray-200">valorização</strong> (alta do preço, sem proventos)
            + <strong className="text-gray-200">dividendos</strong> (proventos pagos no ano ÷ preço no início do ano) ={" "}
            <strong className="text-gray-200">retorno total</strong>. As médias são anuais compostas no período, com os
            proventos reinvestidos na ação no fim de cada ano; a coluna de dividendos é o quanto eles somaram à
            valorização por ano.
          </p>
          <p>
            O <strong className="text-gray-200">retorno real</strong> desconta o IPCA de cada ano dividindo, não
            subtraindo: 20% de retorno com 5% de inflação dá 1,20 ÷ 1,05 − 1 ={" "}
            <strong className="text-gray-200">14,29%</strong> de ganho de poder de compra (e não 15%).
          </p>
        </div>
      </div>

      {data && data.inflacao.length > 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <div className="flex items-baseline justify-between flex-wrap gap-2 mb-2">
            <h2 className="text-sm font-semibold text-white">
              IPCA de {data.inflacao[0].ano} a {data.inflacao[data.inflacao.length - 1].ano}
              {inflacaoMedia !== null && (
                <span className="text-gray-400 font-normal"> · média {formatPercent(inflacaoMedia)} ao ano</span>
              )}
            </h2>
            <span className="text-xs text-gray-600">Fonte: {data.fonte_inflacao}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {data.inflacao.map((i) => (
              <span key={i.ano} className="text-xs bg-gray-800 rounded px-2 py-1 text-gray-300">
                <span className="text-gray-500">{i.ano}</span> {formatPercent(i.ipca)}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="flex gap-6 items-start">
        <aside className="w-64 shrink-0 bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white">Filtros</h2>

          <div>
            <p className="text-xs text-gray-400 mb-2">Período (últimos anos completos)</p>
            <div className="grid grid-cols-4 gap-2">
              {PERIODOS.map((p) => (
                <button
                  key={p}
                  onClick={() => setFilters((f) => ({ ...f, anos: p }))}
                  aria-pressed={filters.anos === p}
                  className={`text-xs px-2 py-1.5 rounded border transition-colors ${
                    filters.anos === p
                      ? "bg-green-700 border-green-600 text-white"
                      : "border-gray-700 text-gray-400 hover:text-white"
                  }`}
                >
                  {p}A
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.periodo_completo}
              onChange={(e) => setFilters((f) => ({ ...f, periodo_completo: e.target.checked }))}
              className="w-4 h-4 accent-green-500 mt-0.5"
            />
            <span className="text-sm text-gray-300">
              Só com o período inteiro
              <span className="block text-xs text-gray-600">Desmarcado, entram ações mais novas (3 anos ou mais)</span>
            </span>
          </label>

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
            label="Retorno real mínimo (% a.a.)"
            value={filters.real_min}
            onChange={(v) => setFilters((f) => ({ ...f, real_min: v }))}
            description="0 = só quem ganhou da inflação"
          />
          <NumberFilter
            label="Dividendos mínimos (% a.a.)"
            value={filters.dividendos_min}
            onChange={(v) => setFilters((f) => ({ ...f, dividendos_min: v }))}
            description="Quanto os proventos somaram por ano"
          />

          <button
            onClick={() => {
              setFilters(DEFAULT_FILTERS);
              setSort({ key: "posicao", dir: "asc" });
            }}
            className="w-full text-xs text-gray-500 hover:text-gray-300 transition-colors py-1"
          >
            Restaurar filtros
          </button>
        </aside>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm text-gray-500">
              {isLoading ? "Carregando..." : `${sorted.length} ${sorted.length === 1 ? "ação" : "ações"}`}
              {sorted.length > 0 && " · clique numa linha para ver ano a ano"}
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

          {cacheAntigo && (
            <div className="mb-3 bg-yellow-950 border border-yellow-800 rounded-lg p-3 text-sm text-yellow-300">
              O cache é de antes desta aba e não tem os retornos ano a ano. Clique em <strong>Atualizar Dados</strong>{" "}
              para recalcular.
            </div>
          )}

          {status?.cached_count === 0 && !isRefreshing && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-12 text-center text-gray-500">
              Nenhum dado em cache. Clique em <strong className="text-gray-400">Atualizar Dados</strong> para buscar
              todas as ações da B3 (pode levar alguns minutos).
            </div>
          )}

          {!isLoading && !cacheAntigo && sorted.length === 0 && (status?.cached_count ?? 0) > 0 && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-8 text-center text-gray-500">
              Nenhuma ação atende os filtros.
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
                      <th className={thClass} onClick={() => toggleSort("anos")}>
                        Período <SortIcon col="anos" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("valorizacao_anual")}>
                        Valorização <SortIcon col="valorizacao_anual" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("dividendos_anual")}>
                        + Dividendos <SortIcon col="dividendos_anual" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("retorno_total_anual")}>
                        = Total <SortIcon col="retorno_total_anual" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("inflacao_anual")}>
                        IPCA <SortIcon col="inflacao_anual" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("retorno_real_anual")}>
                        Real a.a. <SortIcon col="retorno_real_anual" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("retorno_real_acumulado")}>
                        Real acumulado <SortIcon col="retorno_real_acumulado" />
                      </th>
                      <th className={thClass} onClick={() => toggleSort("pl")}>
                        P/L <SortIcon col="pl" />
                      </th>
                      <th className={thClass}>Graham</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800">
                    {sorted.map((e) => (
                      <Fragment key={e.ticker}>
                        <tr
                          onClick={() => setAberta((t) => (t === e.ticker ? null : e.ticker))}
                          className="hover:bg-gray-800/50 transition-colors cursor-pointer"
                        >
                          <td className={`${tdClass} text-gray-500`}>
                            {aberta === e.ticker
                              ? <ChevronDown className="w-3 h-3 inline mr-1" />
                              : <ChevronRight className="w-3 h-3 inline mr-1" />}
                            {e.posicao}
                          </td>
                          <td className={tdClass}>
                            <Link
                              to={`/acao/${e.ticker}`}
                              onClick={(ev) => ev.stopPropagation()}
                              className="font-bold text-green-400 hover:text-green-300"
                            >
                              {e.ticker}
                            </Link>
                          </td>
                          <td className={`${tdClass} hidden md:table-cell text-gray-400 max-w-[180px] truncate`}>
                            {e.company_name ?? "—"}
                          </td>
                          <td className={`${tdClass} text-gray-400`}>
                            {e.ano_inicio}–{e.ano_fim}
                            <span className="text-xs text-gray-600 ml-1">({e.anos}A)</span>
                          </td>
                          <td className={tdClass} style={{ color: pctColor(e.valorizacao_anual) }}>
                            {formatPercent(e.valorizacao_anual)}
                          </td>
                          <td className={tdClass}>{formatPercent(e.dividendos_anual)}</td>
                          <td className={tdClass} style={{ color: pctColor(e.retorno_total_anual) }}>
                            {formatPercent(e.retorno_total_anual)}
                          </td>
                          <td className={`${tdClass} text-gray-400`}>{formatPercent(e.inflacao_anual)}</td>
                          <td className={`${tdClass} font-semibold`} style={{ color: pctColor(e.retorno_real_anual) }}>
                            {formatPercent(e.retorno_real_anual)}
                          </td>
                          <td className={tdClass} style={{ color: pctColor(e.retorno_real_acumulado) }}>
                            {formatPercent(e.retorno_real_acumulado)}
                          </td>
                          <td className={tdClass}>{formatNumber(e.pl)}</td>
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
                        {aberta === e.ticker && (
                          <tr>
                            <td colSpan={12} className="p-0">
                              <HistoricoAnual e={e} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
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
