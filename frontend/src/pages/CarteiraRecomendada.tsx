import { Briefcase, Info, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAnalisarCarteira, useMontarCarteira } from "../hooks/useCarteira";
import { useRefreshScreener, useScreener, useScreenerStatus } from "../hooks/useScreener";
import { formatBRL, formatNumber, formatPercent } from "../lib/formatters";
import type { CarteiraItem, CarteiraResponse, EstrategiaCarteira, MontarCarteiraFilters } from "../types";

type Modo = "minhas" | "montar";

const STORAGE_KEY = "b3_carteira_itens";
const PERIODOS = [5, 10, 15];

const ESTRATEGIAS: { id: EstrategiaCarteira; nome: string; descricao: string }[] = [
  {
    id: "recorrencia",
    nome: "Recorrência de dividendos",
    descricao: "Ações que pagaram em mais anos e com valores mais estáveis (média de recorrência e estabilidade).",
  },
  {
    id: "risco",
    nome: "Menor risco",
    descricao: "Escolhe uma a uma a ação que deixa a carteira com menos oscilação de um ano para o outro.",
  },
  {
    id: "rentabilidade",
    nome: "Maior rentabilidade",
    descricao: "Maior retorno total (preço + dividendos) por ano no período.",
  },
];

const DEFAULT_MONTAR: MontarCarteiraFilters = {
  estrategia: "recorrencia",
  n: 10,
  max_por_setor: 2,
  recorrencia_min: 80,
  dy_min: 4,
  apenas_graham: false,
  anos: 10,
  valor: null,
};

function carregarItens(): CarteiraItem[] {
  try {
    const salvo = localStorage.getItem(STORAGE_KEY);
    if (salvo) return JSON.parse(salvo) as CarteiraItem[];
  } catch {
    // ignora cache corrompido
  }
  return [];
}

function pctColor(v: number | null): string | undefined {
  if (v === null) return "#6b7280";
  return v >= 0 ? "#4ade80" : "#f87171";
}

// Verde ≥ bom, amarelo no meio, vermelho abaixo
function semaforo(v: number | null, bom: number, ruim: number, maiorMelhor = true): string {
  if (v === null) return "#6b7280";
  const ok = maiorMelhor ? v >= bom : v <= bom;
  const mau = maiorMelhor ? v < ruim : v > ruim;
  return ok ? "#4ade80" : mau ? "#f87171" : "#facc15";
}

function NumberInput({
  label,
  value,
  onChange,
  description,
  step = "1",
  placeholder = "Sem filtro",
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  description?: string;
  step?: string;
  placeholder?: string;
}) {
  return (
    <div>
      <label className="block text-xs text-gray-400 mb-1">{label}</label>
      <input
        type="number"
        step={step}
        value={value ?? ""}
        placeholder={placeholder}
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          onChange(Number.isNaN(v) ? null : v);
        }}
        className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-1.5 text-sm text-white focus:outline-none focus:border-green-500"
      />
      {description && <p className="text-xs text-gray-600 mt-0.5">{description}</p>}
    </div>
  );
}

function Kpi({
  titulo,
  valor,
  cor,
  detalhe,
}: {
  titulo: string;
  valor: string;
  cor?: string;
  detalhe?: React.ReactNode;
}) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
      <p className="text-xs text-gray-500 uppercase tracking-wide">{titulo}</p>
      <p className="text-2xl font-bold mt-1" style={{ color: cor ?? "#fff" }}>{valor}</p>
      {detalhe && <div className="text-xs text-gray-500 mt-1 space-y-0.5">{detalhe}</div>}
    </div>
  );
}

function Resultado({ data, onEditar }: { data: CarteiraResponse; onEditar?: () => void }) {
  if (data.acoes.length === 0) {
    return (
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-8 text-center text-gray-500">
        Nenhuma ação atende os critérios. Afrouxe os filtros (recorrência, DY ou máximo por setor).
      </div>
    );
  }
  const parcial = data.historico.some((h) => h.cobertura < 100);
  const th = "px-3 py-2 text-left text-xs font-medium text-gray-400 uppercase tracking-wide whitespace-nowrap";
  const td = "px-3 py-2 text-sm text-gray-300 whitespace-nowrap";

  return (
    <div className="space-y-4">
      {data.nao_encontrados.length > 0 && (
        <div className="bg-yellow-950 border border-yellow-800 rounded-lg p-3 text-sm text-yellow-300">
          Fora do cache do screener: {data.nao_encontrados.join(", ")}. Confira o ticker ou clique em Atualizar Dados.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi
          titulo="Rentabilidade esperada"
          valor={`${formatPercent(data.retorno_esperado)} a.a.`}
          cor={pctColor(data.retorno_esperado)}
          detalhe={
            <>
              <p>
                Real (acima do IPCA): <span style={{ color: pctColor(data.retorno_real_esperado) }}>
                  {formatPercent(data.retorno_real_esperado)} a.a.
                </span>
              </p>
              <p>
                Valorização {formatPercent(data.valorizacao_anual)} + dividendos reinvestidos, em{" "}
                {data.ano_inicio}–{data.ano_fim}
              </p>
            </>
          }
        />
        <Kpi
          titulo="Dividendos esperados"
          valor={`${formatPercent(data.dy_esperado)} a.a.`}
          cor="#4ade80"
          detalhe={
            data.renda_mensal !== null ? (
              <>
                <p>
                  ≈ <span className="text-gray-200">{formatBRL(data.renda_mensal)}</span> por mês (
                  {formatBRL(data.renda_anual)} por ano)
                </p>
                <p>sobre {formatBRL(data.valor)}, pelo DY médio de 5 anos</p>
              </>
            ) : (
              <p>DY médio de 5 anos no preço atual. Informe o valor a investir para ver em R$.</p>
            )
          }
        />
        <Kpi
          titulo="Risco (oscilação anual)"
          valor={formatPercent(data.volatilidade)}
          cor={semaforo(data.volatilidade, 15, 25, false)}
          detalhe={
            <>
              <p>
                2 em cada 3 anos entre {formatPercent(data.faixa_min)} e {formatPercent(data.faixa_max)}
              </p>
              <p>
                Pior ano <span style={{ color: pctColor(data.pior_ano) }}>{formatPercent(data.pior_ano)}</span> ·{" "}
                {data.anos_negativos} {data.anos_negativos === 1 ? "ano negativo" : "anos negativos"}
              </p>
              <p>Correlação média entre as ações: {formatNumber(data.correlacao_media)}</p>
            </>
          }
        />
        <Kpi
          titulo="Previsibilidade dos dividendos"
          valor={data.estabilidade_renda !== null ? formatNumber(data.estabilidade_renda, 0) : "—"}
          cor={semaforo(data.estabilidade_renda, 75, 50)}
          detalhe={
            <>
              <p>Estabilidade da renda da carteira (0–100)</p>
              <p>
                Recorrência {formatPercent(data.recorrencia, 0)} · estabilidade por ação{" "}
                {formatNumber(data.estabilidade, 0)}
              </p>
              <p>
                {data.anos_sem_dividendo === 0
                  ? "Recebeu dividendos em todos os anos"
                  : `${data.anos_sem_dividendo} ano(s) sem dividendos`}
              </p>
            </>
          }
        />
      </div>

      {data.historico.length > 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <div className="flex items-baseline justify-between flex-wrap gap-2 mb-2">
            <h2 className="text-sm font-semibold text-white">Como a carteira teria rendido, ano a ano</h2>
            <span className="text-xs text-gray-500">
              Acumulado {formatPercent(data.retorno_acumulado)}
              {data.valor_final_historico !== null && ` · ${formatBRL(data.valor)} → ${formatBRL(data.valor_final_historico)}`}
            </span>
          </div>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={data.historico} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid stroke="#262626" vertical={false} />
              <XAxis dataKey="ano" tick={{ fill: "#9ca3af", fontSize: 11 }} stroke="#404040" />
              <YAxis unit="%" tick={{ fill: "#9ca3af", fontSize: 11 }} stroke="#404040" />
              <ReferenceLine y={0} stroke="#737373" />
              <Tooltip
                contentStyle={{ background: "#111827", border: "1px solid #374151", fontSize: 12 }}
                labelStyle={{ color: "#e5e7eb" }}
                formatter={(v: number, nome: string) => [formatPercent(v), nome]}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="dividendos" name="Dividendos" stackId="r" fill="#22c55e" />
              <Bar dataKey="valorizacao" name="Valorização" stackId="r" fill="#3b82f6" />
            </BarChart>
          </ResponsiveContainer>
          <p className="text-xs text-gray-600 mt-1">
            Carteira rebalanceada no fim de cada ano para os pesos escolhidos.
            {parcial && " Em anos em que alguma ação ainda não tinha cotação, o peso dela foi dividido entre as outras."}
          </p>
        </div>
      )}

      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 pt-3">
          <h2 className="text-sm font-semibold text-white">
            {data.acoes.length} {data.acoes.length === 1 ? "ação" : "ações"}
            {data.candidatas !== null && (
              <span className="text-gray-500 font-normal"> · escolhidas entre {data.candidatas} candidatas</span>
            )}
          </h2>
          {onEditar && (
            <button onClick={onEditar} className="text-xs text-green-400 hover:text-green-300">
              Ajustar estas ações em "Escolher ações" →
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-gray-800">
              <tr>
                <th className={th}>Ticker</th>
                <th className={`${th} hidden xl:table-cell`}>Setor</th>
                <th className={th}>Peso</th>
                <th className={th}>DY esperado</th>
                <th className={th}>Recorrência</th>
                <th className={th}>Estabilidade</th>
                <th className={th}>Retorno a.a.</th>
                <th className={th}>Real a.a.</th>
                <th className={th}>Oscilação</th>
                <th className={th}>Pior ano</th>
                <th className={th}>P/L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {data.acoes.map((a) => (
                <tr key={a.ticker} className="hover:bg-gray-800/50">
                  <td className={td}>
                    <Link to={`/acao/${a.ticker}`} className="font-bold text-green-400 hover:text-green-300">
                      {a.ticker}
                    </Link>
                    {a.aprovado_graham && (
                      <span className="ml-2 bg-green-900 text-green-300 text-[10px] px-1.5 py-0.5 rounded-full">Graham</span>
                    )}
                    <span className="block text-xs text-gray-500 max-w-[160px] truncate">{a.company_name ?? ""}</span>
                  </td>
                  <td className={`${td} hidden xl:table-cell text-gray-400`}>{a.setor}</td>
                  <td className={td}>{formatPercent(a.peso)}</td>
                  <td className={td}>{formatPercent(a.dy_esperado)}</td>
                  <td className={td} style={{ color: semaforo(a.recorrencia, 90, 70) }}>
                    {formatPercent(a.recorrencia, 0)}
                  </td>
                  <td className={td} style={{ color: semaforo(a.estabilidade, 70, 40) }}>
                    {formatNumber(a.estabilidade, 0)}
                  </td>
                  <td className={td} style={{ color: pctColor(a.retorno_total_anual) }}>
                    {formatPercent(a.retorno_total_anual)}
                    <span className="text-xs text-gray-600 ml-1">({a.anos}A)</span>
                  </td>
                  <td className={td} style={{ color: pctColor(a.retorno_real_anual) }}>
                    {formatPercent(a.retorno_real_anual)}
                  </td>
                  <td className={td}>{formatPercent(a.volatilidade)}</td>
                  <td className={td} style={{ color: pctColor(a.pior_ano) }}>{formatPercent(a.pior_ano)}</td>
                  <td className={td}>{formatNumber(a.pl)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function EscolherAcoes({
  itens,
  setItens,
  anos,
  valor,
}: {
  itens: CarteiraItem[];
  setItens: (f: (prev: CarteiraItem[]) => CarteiraItem[]) => void;
  anos: number;
  valor: number | null;
}) {
  const [novo, setNovo] = useState("");
  const { data: todas } = useScreener({});
  const { data, isFetching, error } = useAnalisarCarteira(itens, anos, valor);
  const opcoes = useMemo(
    () => [...(todas ?? [])].sort((a, b) => a.ticker.localeCompare(b.ticker)),
    [todas],
  );

  function adicionar() {
    const tickers = novo
      .toUpperCase()
      .split(/[\s,;]+/)
      .filter(Boolean);
    if (tickers.length === 0) return;
    setItens((prev) => {
      const existentes = new Set(prev.map((i) => i.ticker));
      return [...prev, ...tickers.filter((t) => !existentes.has(t)).map((t) => ({ ticker: t, peso: null }))];
    });
    setNovo("");
  }

  const somaPesos = itens.reduce((s, i) => s + (i.peso ?? 0), 0);

  return (
    <div className="flex gap-6 items-start flex-col lg:flex-row">
      <aside className="w-full lg:w-72 shrink-0 bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white">Suas ações</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            adicionar();
          }}
          className="flex gap-2"
        >
          <input
            list="carteira-tickers"
            value={novo}
            onChange={(e) => setNovo(e.target.value)}
            placeholder="Ticker (ex: TAEE11)"
            className="flex-1 min-w-0 bg-gray-800 border border-gray-700 rounded px-3 py-1.5 text-sm text-white focus:outline-none focus:border-green-500"
          />
          <datalist id="carteira-tickers">
            {opcoes.map((o) => (
              <option key={o.ticker} value={o.ticker}>{o.company_name ?? ""}</option>
            ))}
          </datalist>
          <button type="submit" className="bg-green-700 hover:bg-green-600 text-white rounded px-2" aria-label="Adicionar">
            <Plus className="w-4 h-4" />
          </button>
        </form>
        <p className="text-xs text-gray-600 -mt-2">Dá para colar vários separados por vírgula.</p>

        {itens.length === 0 ? (
          <p className="text-sm text-gray-500">Adicione ações para ver a rentabilidade esperada.</p>
        ) : (
          <div className="space-y-2">
            <div className="flex text-xs text-gray-500">
              <span className="flex-1">Ticker</span>
              <span className="w-20 text-right">Peso</span>
              <span className="w-7" />
            </div>
            {itens.map((item) => (
              <div key={item.ticker} className="flex items-center gap-2">
                <span className="flex-1 text-sm font-bold text-green-400">{item.ticker}</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={item.peso ?? ""}
                  placeholder="igual"
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    setItens((prev) =>
                      prev.map((i) => (i.ticker === item.ticker ? { ...i, peso: Number.isNaN(v) ? null : v } : i)),
                    );
                  }}
                  className="w-20 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-sm text-white text-right focus:outline-none focus:border-green-500"
                />
                <button
                  onClick={() => setItens((prev) => prev.filter((i) => i.ticker !== item.ticker))}
                  className="w-7 text-gray-500 hover:text-red-400"
                  aria-label={`Remover ${item.ticker}`}
                >
                  <Trash2 className="w-4 h-4 mx-auto" />
                </button>
              </div>
            ))}
            <p className="text-xs text-gray-600">
              {somaPesos > 0
                ? `Pesos em %: soma ${formatNumber(somaPesos, 0)}%. Em branco = divide o que falta para 100%.${somaPesos > 100 ? " Acima de 100%, tudo é reescalado." : ""}`
                : "Peso em %. Em branco = todas com o mesmo peso."}
            </p>
            <button
              onClick={() => setItens(() => [])}
              className="w-full text-xs text-gray-500 hover:text-gray-300 transition-colors py-1"
            >
              Limpar carteira
            </button>
          </div>
        )}
      </aside>

      <div className="flex-1 min-w-0 w-full">
        {isFetching && (
          <p className="text-xs text-gray-500 mb-2 flex items-center gap-1">
            <Loader2 className="w-3 h-3 animate-spin" /> Calculando...
          </p>
        )}
        {error && <p className="text-sm text-red-400 mb-2">{(error as Error).message}</p>}
        {itens.length > 0 && data && <Resultado data={data} />}
      </div>
    </div>
  );
}

function MontarCarteira({
  filters,
  setFilters,
  onEditar,
}: {
  filters: MontarCarteiraFilters;
  setFilters: (f: (prev: MontarCarteiraFilters) => MontarCarteiraFilters) => void;
  onEditar: (itens: CarteiraItem[]) => void;
}) {
  const { data, isFetching, error } = useMontarCarteira(filters);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {ESTRATEGIAS.map((e) => (
          <button
            key={e.id}
            onClick={() => setFilters((f) => ({ ...f, estrategia: e.id }))}
            aria-pressed={filters.estrategia === e.id}
            className={`text-left rounded-xl border p-4 transition-colors ${
              filters.estrategia === e.id
                ? "bg-green-950 border-green-600"
                : "bg-gray-900 border-gray-800 hover:border-gray-600"
            }`}
          >
            <p className={`text-sm font-semibold ${filters.estrategia === e.id ? "text-green-300" : "text-white"}`}>
              {e.nome}
            </p>
            <p className="text-xs text-gray-500 mt-1">{e.descricao}</p>
          </button>
        ))}
      </div>

      <div className="flex gap-6 items-start flex-col lg:flex-row">
        <aside className="w-full lg:w-72 shrink-0 bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white">Regras da carteira</h2>
          <NumberInput
            label="Quantidade de ações"
            value={filters.n}
            onChange={(v) => setFilters((f) => ({ ...f, n: Math.min(30, Math.max(2, Math.round(v ?? 10))) }))}
            placeholder="10"
          />
          <NumberInput
            label="Máximo por setor"
            value={filters.max_por_setor}
            onChange={(v) => setFilters((f) => ({ ...f, max_por_setor: Math.max(1, Math.round(v ?? 2)) }))}
            description="Diversifica; uma só classe por empresa"
            placeholder="2"
          />
          <NumberInput
            label="Recorrência mínima (%)"
            value={filters.recorrencia_min}
            onChange={(v) => setFilters((f) => ({ ...f, recorrencia_min: v }))}
            description="% dos últimos 10 anos com provento"
            step="10"
          />
          <NumberInput
            label="DY mínimo (%)"
            value={filters.dy_min}
            onChange={(v) => setFilters((f) => ({ ...f, dy_min: v }))}
            description="DY médio de 5 anos"
            step="0.5"
          />
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.apenas_graham}
              onChange={(e) => setFilters((f) => ({ ...f, apenas_graham: e.target.checked }))}
              className="w-4 h-4 accent-green-500"
            />
            <span className="text-sm text-gray-300">Apenas aprovadas por Graham</span>
          </label>
          <p className="text-xs text-gray-600">
            Todas as estratégias usam só ações que pagaram nos últimos 12 meses, com ao menos 5 anos de cotação.
            Pesos iguais.
          </p>
          <button
            onClick={() => setFilters((f) => ({ ...DEFAULT_MONTAR, estrategia: f.estrategia, anos: f.anos, valor: f.valor }))}
            className="w-full text-xs text-gray-500 hover:text-gray-300 transition-colors py-1"
          >
            Restaurar regras
          </button>
        </aside>

        <div className="flex-1 min-w-0 w-full">
          {isFetching && (
            <p className="text-xs text-gray-500 mb-2 flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" /> Montando...
            </p>
          )}
          {error && <p className="text-sm text-red-400 mb-2">{(error as Error).message}</p>}
          {data && (
            <Resultado
              data={data}
              onEditar={() => onEditar(data.acoes.map((a) => ({ ticker: a.ticker, peso: null })))}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export default function CarteiraRecomendada() {
  const [modo, setModo] = useState<Modo>("montar");
  const [itens, setItens] = useState<CarteiraItem[]>(carregarItens);
  const [anos, setAnos] = useState(10);
  const [valor, setValor] = useState<number | null>(null);
  const [montar, setMontar] = useState<MontarCarteiraFilters>(DEFAULT_MONTAR);

  const { data: status } = useScreenerStatus();
  const refresh = useRefreshScreener();
  const isRefreshing = status?.running || refresh.isPending;
  const lastUpdated = status?.last_updated ? new Date(status.last_updated + "Z").toLocaleString("pt-BR") : null;

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(itens));
  }, [itens]);

  // Período e valor valem para os dois modos
  useEffect(() => {
    setMontar((f) => (f.anos === anos && f.valor === valor ? f : { ...f, anos, valor }));
  }, [anos, valor]);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <Briefcase className="w-6 h-6 text-green-400" />
            <h1 className="text-2xl font-bold text-white">Carteira Recomendada</h1>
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
            <strong className="text-gray-200">Rentabilidade esperada</strong> = quanto a carteira rendeu por ano no
            período (preço + dividendos reinvestidos, rebalanceada todo ano). <strong className="text-gray-200">
            Dividendos esperados</strong> = DY médio de 5 anos de cada ação, pelo peso. <strong className="text-gray-200">
            Risco</strong> = quanto o retorno variou de um ano para o outro (desvio padrão).{" "}
            <strong className="text-gray-200">Previsibilidade</strong> = 100 × (1 − variação relativa dos dividendos
            que a carteira recebeu a cada ano).
          </p>
          <p className="text-gray-500">
            É o histórico, não uma promessa: a estratégia "maior rentabilidade" escolhe justamente quem mais subiu no
            passado, então tende a superestimar o futuro.
          </p>
        </div>
      </div>

      <div className="flex items-end gap-4 flex-wrap">
        <div className="flex rounded-lg border border-gray-700 overflow-hidden">
          {(
            [
              ["montar", "Montar carteira"],
              ["minhas", "Escolher ações"],
            ] as [Modo, string][]
          ).map(([id, nome]) => (
            <button
              key={id}
              onClick={() => setModo(id)}
              aria-pressed={modo === id}
              className={`px-4 py-2 text-sm transition-colors ${
                modo === id ? "bg-green-700 text-white" : "bg-gray-900 text-gray-400 hover:text-white"
              }`}
            >
              {nome}
            </button>
          ))}
        </div>

        <div>
          <p className="text-xs text-gray-400 mb-1">Período (anos completos)</p>
          <div className="flex gap-2">
            {PERIODOS.map((p) => (
              <button
                key={p}
                onClick={() => setAnos(p)}
                aria-pressed={anos === p}
                className={`text-xs px-3 py-1.5 rounded border transition-colors ${
                  anos === p ? "bg-green-700 border-green-600 text-white" : "border-gray-700 text-gray-400 hover:text-white"
                }`}
              >
                {p}A
              </button>
            ))}
          </div>
        </div>

        <div className="w-48">
          <NumberInput
            label="Valor a investir (R$)"
            value={valor}
            onChange={(v) => setValor(v !== null && v > 0 ? v : null)}
            step="1000"
            placeholder="Opcional"
          />
        </div>
      </div>

      {status?.cached_count === 0 && !isRefreshing && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-12 text-center text-gray-500">
          Nenhum dado em cache. Clique em <strong className="text-gray-400">Atualizar Dados</strong> para buscar todas as
          ações da B3 (pode levar alguns minutos).
        </div>
      )}

      {modo === "montar" ? (
        <MontarCarteira
          filters={montar}
          setFilters={setMontar}
          onEditar={(novos) => {
            setItens(() => novos);
            setModo("minhas");
          }}
        />
      ) : (
        <EscolherAcoes itens={itens} setItens={setItens} anos={anos} valor={valor} />
      )}
    </div>
  );
}
