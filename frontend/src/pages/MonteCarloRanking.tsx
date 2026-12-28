import { ChevronDown, ChevronRight, ChevronUp, Dice5, Download, Info, Loader2, RefreshCw } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAnalisarCarteira, useMonteCarloRanking } from "../hooks/useCarteira";
import { useRefreshScreener, useScreenerStatus } from "../hooks/useScreener";
import { formatBRL, formatPercent } from "../lib/formatters";
import type { MonteCarloRankingEntry } from "../types";

type SortKey =
  | "anos"
  | "real_historico_anual"
  | "mediana_real_anual"
  | "p5_real_anual"
  | "p95_real_anual"
  | "prob_ganhar_inflacao"
  | "prob_dobrar_real"
  | "prob_queda_30"
  | "dy_esperado";
type SortDir = "asc" | "desc";

// Botões "Ordenar por": vários marcados = média das posições em cada critério
const PRESETS: { label: string; key: SortKey; dir: SortDir }[] = [
  { label: "Mediana real a.a.", key: "mediana_real_anual", dir: "desc" },
  { label: "Cenário ruim (5%)", key: "p5_real_anual", dir: "desc" },
  { label: "Chance de ganhar da inflação", key: "prob_ganhar_inflacao", dir: "desc" },
  { label: "Chance de dobrar", key: "prob_dobrar_real", dir: "desc" },
  { label: "Menor chance de queda de 30%", key: "prob_queda_30", dir: "asc" },
  { label: "Cenário bom (95%)", key: "p95_real_anual", dir: "desc" },
];
const PADRAO = [PRESETS[0].label, PRESETS[1].label];

const PERIODOS: { anos: number; label: string }[] = [
  { anos: 10, label: "10 anos" },
  { anos: 15, label: "15 anos" },
  { anos: 20, label: "20 anos" },
  { anos: 30, label: "Máximo" },
];
const HORIZONTES = [5, 10, 20, 30];
const VALOR_EXEMPLO = 100;

function compara(key: SortKey, dir: SortDir, a: MonteCarloRankingEntry, b: MonteCarloRankingEntry): number {
  const av = a[key];
  const bv = b[key];
  if (av === null) return bv === null ? 0 : 1;
  if (bv === null) return -1;
  return dir === "asc" ? av - bv : bv - av;
}

/** Posição em cada critério marcado (empates dividem a posição); a ordem final é a média. */
function rankCombinado(
  entries: MonteCarloRankingEntry[],
  criterios: { key: SortKey; dir: SortDir }[],
): Map<string, number> {
  const soma = new Map<string, number>(entries.map((e) => [e.ticker, 0]));
  for (const c of criterios) {
    const ordenadas = [...entries].sort((a, b) => compara(c.key, c.dir, a, b));
    let posicao = 0;
    ordenadas.forEach((e, i) => {
      if (i === 0 || compara(c.key, c.dir, ordenadas[i - 1], e) !== 0) posicao = i + 1;
      soma.set(e.ticker, (soma.get(e.ticker) ?? 0) + posicao);
    });
  }
  return new Map([...soma].map(([t, v]) => [t, v / Math.max(1, criterios.length)]));
}

function pctColor(v: number | null): string | undefined {
  if (v === null) return "#6b7280";
  return v >= 0 ? "#4ade80" : "#f87171";
}

function chanceColor(v: number, bom: number, ruim: number, maiorMelhor = true): string {
  const ok = maiorMelhor ? v >= bom : v <= bom;
  const mal = maiorMelhor ? v < ruim : v > ruim;
  return ok ? "#4ade80" : mal ? "#f87171" : "#facc15";
}

function NumberFilter({
  label,
  value,
  onChange,
  description,
  placeholder = "Sem filtro",
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  description: string;
  placeholder?: string;
}) {
  return (
    <div>
      <label className="block text-xs text-gray-400 mb-1">{label}</label>
      <input
        type="number"
        step="0.5"
        value={value ?? ""}
        placeholder={placeholder}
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

function Botoes<T extends number>({
  opcoes,
  valor,
  onChange,
}: {
  opcoes: { v: T; label: string }[];
  valor: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex rounded-lg border border-gray-700 overflow-hidden">
      {opcoes.map((o) => (
        <button
          key={o.v}
          onClick={() => onChange(o.v)}
          className={`flex-1 text-xs px-2 py-1.5 transition-colors ${
            valor === o.v ? "bg-green-700 text-white" : "text-gray-400 hover:text-white"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function exportCSV(data: MonteCarloRankingEntry[], horizonte: number) {
  const headers = [
    "Posição", "Ticker", "Empresa", "Setor", "Histórico", "Anos", "Real histórico a.a. %",
    `Mediana real a.a. % (${horizonte} anos)`, "Cenário ruim 5% a.a. %", "Cenário bom 95% a.a. %",
    "Chance de ganhar da inflação %", "Chance de dobrar (real) %", "Chance de queda >= 30% %",
    "Queda máxima mediana %", "DY esperado %", "Aprovado Graham",
  ];
  const rows = data.map((e, i) => [
    i + 1, e.ticker, e.company_name ?? "", e.setor ?? "", `${e.ano_inicio}-${e.ano_fim}`, e.anos,
    e.real_historico_anual ?? "", e.mediana_real_anual, e.p5_real_anual, e.p95_real_anual,
    e.prob_ganhar_inflacao, e.prob_dobrar_real, e.prob_queda_30, e.queda_maxima_mediana,
    e.dy_esperado ?? "", e.aprovado_graham ? "Sim" : "Não",
  ]);
  const csv = [headers, ...rows].map((r) => r.join(";")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "ranking-monte-carlo.csv";
  a.click();
  URL.revokeObjectURL(url);
}

/** Leque de futuros de uma ação: reaproveita a análise da aba Carteira com essa ação sozinha. */
function Detalhe({
  e,
  anos,
  horizonte,
  inflacao,
  semente,
}: {
  e: MonteCarloRankingEntry;
  anos: number;
  horizonte: number;
  inflacao: number | null;
  semente: number;
}) {
  const itens = useMemo(() => [{ ticker: e.ticker, peso: 100 }], [e.ticker]);
  const { data, isLoading } = useAnalisarCarteira(itens, anos, null, horizonte, inflacao, semente);
  const mc = data?.monte_carlo;
  const pontos = useMemo(
    () =>
      (mc?.percentis_real ?? []).map((p) => ({
        ano: new Date().getFullYear() + p.ano,
        faixa90: [p.p5 * VALOR_EXEMPLO, p.p95 * VALOR_EXEMPLO] as [number, number],
        faixa50: [p.p25 * VALOR_EXEMPLO, p.p75 * VALOR_EXEMPLO] as [number, number],
        mediana: p.p50 * VALOR_EXEMPLO,
      })),
    [mc],
  );
  const t = mc?.teste_passado;

  return (
    <div className="px-4 py-4 bg-gray-950/60 grid md:grid-cols-[2fr_1fr] gap-6">
      <div>
        <p className="text-xs text-gray-400 mb-2">
          R$ 100 investidos hoje em {e.ticker}, em reais de hoje ({(mc?.simulacoes ?? 20000).toLocaleString("pt-BR")}{" "}
          futuros). Faixa clara = 90% dos futuros; escura = 50%; linha = mediana.
        </p>
        {isLoading || !mc ? (
          <div className="h-56 flex items-center justify-center text-gray-500 text-sm">
            <Loader2 className="w-4 h-4 animate-spin mr-2" /> Simulando...
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={240}>
            <ComposedChart data={pontos} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#1f2937" strokeDasharray="3 3" />
              <XAxis dataKey="ano" stroke="#6b7280" fontSize={11} />
              <YAxis
                stroke="#6b7280"
                fontSize={11}
                scale="log"
                domain={["auto", "auto"]}
                allowDataOverflow
                tickFormatter={(v: number) => `R$ ${Math.round(v)}`}
                width={72}
              />
              <Tooltip
                contentStyle={{ background: "#111827", border: "1px solid #374151", fontSize: 12 }}
                formatter={(v: number | [number, number], nome: string) => {
                  const txt = Array.isArray(v) ? `${formatBRL(v[0])} a ${formatBRL(v[1])}` : formatBRL(v);
                  const rotulo = nome === "faixa90" ? "90% dos futuros" : nome === "faixa50" ? "50% dos futuros" : "Mediana";
                  return [txt, rotulo];
                }}
              />
              <ReferenceLine y={VALOR_EXEMPLO} stroke="#9ca3af" strokeDasharray="4 4" />
              <Area dataKey="faixa90" stroke="none" fill="#16a34a" fillOpacity={0.15} isAnimationActive={false} />
              <Area dataKey="faixa50" stroke="none" fill="#16a34a" fillOpacity={0.35} isAnimationActive={false} />
              <Line dataKey="mediana" stroke="#4ade80" strokeWidth={2} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="text-xs text-gray-400 space-y-1.5">
        <p>
          <span className="text-gray-500">Histórico usado:</span> {e.ano_inicio}–{e.ano_fim} ({e.anos} anos)
        </p>
        <p>
          <span className="text-gray-500">Real histórico a.a.:</span>{" "}
          <span style={{ color: pctColor(e.real_historico_anual) }}>{formatPercent(e.real_historico_anual)}</span>
        </p>
        <p>
          <span className="text-gray-500">Volatilidade anual:</span> {formatPercent(e.volatilidade)} ·{" "}
          <span className="text-gray-500">pior ano:</span>{" "}
          <span style={{ color: pctColor(e.pior_ano) }}>{formatPercent(e.pior_ano)}</span>
        </p>
        <p>
          <span className="text-gray-500">Em {horizonte} anos, R$ 100 viram (real, mediana):</span>{" "}
          {formatBRL(e.mediana_final_real * VALOR_EXEMPLO)}
        </p>
        <p>
          <span className="text-gray-500">Faixa de 50%:</span> {formatPercent(e.p25_real_anual)} a{" "}
          {formatPercent(e.p75_real_anual)} a.a.
        </p>
        <p>
          <span className="text-gray-500">Chance de perder em reais nominais:</span> {formatPercent(e.prob_perda_nominal)}
        </p>
        <p>
          <span className="text-gray-500">Queda máxima típica (do pico):</span>{" "}
          <span style={{ color: pctColor(e.queda_maxima_mediana) }}>{formatPercent(e.queda_maxima_mediana)}</span>
        </p>
        {t && (
          <p className="pt-1 text-gray-500">
            Teste no passado desta ação: em {t.dentro_90} de {t.janelas} janelas de {t.anos_janela} anos o resultado
            real caiu na faixa de 90%.
          </p>
        )}
        <Link to="/carteira" className="inline-block pt-1 text-green-400 hover:underline">
          Simular com aportes ou em carteira →
        </Link>
      </div>
    </div>
  );
}

export default function MonteCarloRanking() {
  const [anos, setAnos] = useState(30);
  const [horizonte, setHorizonte] = useState(10);
  const [inflacao, setInflacao] = useState<number | null>(null);
  const [semente, setSemente] = useState(0);
  const [anosMin, setAnosMin] = useState<number | null>(15);
  const [apenasGraham, setApenasGraham] = useState(false);
  const [dyMin, setDyMin] = useState<number | null>(null);
  const [chanceMin, setChanceMin] = useState<number | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir } | null>(null);
  const [criterios, setCriterios] = useState<string[]>(PADRAO);
  const [aberto, setAberto] = useState<string | null>(null);

  const { data: status } = useScreenerStatus();
  const refresh = useRefreshScreener();
  const isRefreshing = status?.running || refresh.isPending;
  const { data, isLoading, isFetching, error } = useMonteCarloRanking({ anos, horizonte, inflacao, semente });

  const filtradas = useMemo(
    () =>
      (data?.itens ?? []).filter(
        (e) =>
          (anosMin === null || e.anos >= anosMin) &&
          (!apenasGraham || e.aprovado_graham) &&
          (dyMin === null || (e.dy_esperado ?? 0) >= dyMin) &&
          (chanceMin === null || e.prob_ganhar_inflacao >= chanceMin),
      ),
    [data, anosMin, apenasGraham, dyMin, chanceMin],
  );

  const ativos = PRESETS.filter((p) => criterios.includes(p.label));
  const media = useMemo(
    () => rankCombinado(filtradas, ativos.length ? ativos : [PRESETS[0]]),
    [filtradas, criterios],
  );
  const ordenadas = useMemo(() => {
    if (sort) return [...filtradas].sort((a, b) => compara(sort.key, sort.dir, a, b));
    return [...filtradas].sort(
      (a, b) =>
        (media.get(a.ticker) ?? 0) - (media.get(b.ticker) ?? 0) || b.mediana_real_anual - a.mediana_real_anual,
    );
  }, [filtradas, sort, media]);

  function toggleSort(key: SortKey) {
    setSort((prev) =>
      prev?.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "prob_queda_30" ? "asc" : "desc" },
    );
    setCriterios([]);
  }

  function toggleCriterio(label: string) {
    setSort(null);
    setCriterios((prev) => (prev.includes(label) ? prev.filter((l) => l !== label) : [...prev, label]));
  }

  function SortIcon({ col }: { col: SortKey }) {
    if (sort?.key !== col) return <ChevronDown className="w-3 h-3 opacity-30 inline ml-1" />;
    return sort.dir === "desc" ? (
      <ChevronDown className="w-3 h-3 text-green-400 inline ml-1" />
    ) : (
      <ChevronUp className="w-3 h-3 text-green-400 inline ml-1" />
    );
  }

  const th = "px-2 py-2 text-left text-xs font-medium text-gray-400 align-bottom";
  const thSort = `${th} cursor-pointer hover:text-white select-none`;
  const td = "px-2 py-2 text-sm whitespace-nowrap";

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <Dice5 className="w-6 h-6 text-green-400" />
            <h1 className="text-2xl font-bold text-white">Monte Carlo de todas as ações</h1>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            {data
              ? `${data.itens.length} ações simuladas · ${data.simulacoes.toLocaleString("pt-BR")} futuros de ${
                  data.horizonte
                } anos cada · IPCA esperado ${formatPercent(data.inflacao_esperada_anual)} a.a. (${
                  data.fonte_inflacao_esperada
                })`
              : "Simulando as ações do cache..."}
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
            Cada ação é simulada sozinha, com o mesmo método da aba Carteira: futuros montados com trechos de anos reais
            seguidos da própria ação (preço + dividendos reinvestidos) e com a incerteza da média histórica. Tudo em{" "}
            <strong className="text-gray-200">reais de hoje</strong> (descontado o IPCA esperado).
          </p>
          <p>
            <strong className="text-gray-200">Ranking padrão</strong> = média das posições em{" "}
            <strong className="text-gray-200">mediana real a.a.</strong> (o futuro típico) e{" "}
            <strong className="text-gray-200">cenário ruim</strong> (o retorno a.a. que só 5% dos futuros ficam abaixo).
            Assim sobe quem rende bem <em>e</em> aguenta o pior caso; troque os critérios ao lado.
          </p>
          <p className="text-gray-500">
            É o passado de cada ação projetado para frente: quem teve uma década excepcional aparece otimista. Ações com
            pouca história ficam de fora por padrão (mínimo de 15 anos).
          </p>
        </div>
      </div>

      <div className="flex gap-6 items-start flex-col lg:flex-row">
        <aside className="w-full lg:w-64 shrink-0 bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-4">
          <div>
            <p className="text-xs text-gray-400 mb-1">Histórico usado</p>
            <Botoes opcoes={PERIODOS.map((p) => ({ v: p.anos, label: p.label }))} valor={anos} onChange={setAnos} />
          </div>
          <div>
            <p className="text-xs text-gray-400 mb-1">Horizonte da simulação</p>
            <Botoes opcoes={HORIZONTES.map((h) => ({ v: h, label: `${h} anos` }))} valor={horizonte} onChange={setHorizonte} />
          </div>
          <NumberFilter
            label="Inflação fixa (% a.a.)"
            value={inflacao}
            onChange={setInflacao}
            placeholder="Focus"
            description="Em branco = IPCA esperado do Focus"
          />
          <button
            onClick={() => setSemente((s) => s + 1)}
            className="w-full flex items-center justify-center gap-2 text-xs border border-gray-700 rounded px-3 py-1.5 text-gray-300 hover:text-white"
          >
            <Dice5 className="w-4 h-4" /> Sortear de novo
          </button>

          <hr className="border-gray-800" />

          <NumberFilter
            label="Mínimo de anos de história"
            value={anosMin}
            onChange={setAnosMin}
            description="Anos com cotação e proventos usados na simulação"
          />
          <NumberFilter
            label="Chance mínima de ganhar da inflação (%)"
            value={chanceMin}
            onChange={setChanceMin}
            description="No fim do horizonte"
          />
          <NumberFilter label="DY esperado mínimo (%)" value={dyMin} onChange={setDyMin} description="DY 5A, ou 12M" />
          <label className="flex items-center gap-2 text-sm text-gray-300">
            <input type="checkbox" checked={apenasGraham} onChange={(e) => setApenasGraham(e.target.checked)} />
            Só aprovadas por Graham
          </label>

          <div>
            <p className="text-xs text-gray-400 mb-1">Ordenar por</p>
            <p className="text-xs text-gray-600 mb-2">
              Marque um ou mais. Com vários, vale a média das posições em cada critério.
            </p>
            <div className="grid grid-cols-2 gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  onClick={() => toggleCriterio(p.label)}
                  aria-pressed={criterios.includes(p.label)}
                  className={`text-xs px-2 py-1.5 rounded border transition-colors ${
                    criterios.includes(p.label)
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
            onClick={() => {
              setAnos(30);
              setHorizonte(10);
              setInflacao(null);
              setSemente(0);
              setAnosMin(15);
              setApenasGraham(false);
              setDyMin(null);
              setChanceMin(null);
              setSort(null);
              setCriterios(PADRAO);
            }}
            className="w-full text-xs text-gray-500 hover:text-gray-300 transition-colors py-1"
          >
            Restaurar filtros
          </button>
        </aside>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm text-gray-500 flex items-center gap-2">
              {isLoading ? "Simulando todas as ações..." : `${ordenadas.length} ${ordenadas.length === 1 ? "ação" : "ações"}`}
              {isFetching && !isLoading && <Loader2 className="w-3 h-3 animate-spin" />}
            </span>
            {ordenadas.length > 0 && (
              <button
                onClick={() => exportCSV(ordenadas, horizonte)}
                className="flex items-center gap-1 text-xs text-gray-400 hover:text-white"
              >
                <Download className="w-4 h-4" /> Exportar CSV
              </button>
            )}
          </div>

          {error && <p className="text-red-400 text-sm mb-3">{String(error)}</p>}
          {data && data.com_historico === 0 && (
            <p className="text-gray-400 text-sm mb-3">
              O cache ainda não tem retornos anuais. Clique em <strong>Atualizar Dados</strong>.
            </p>
          )}

          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-gray-800">
                <tr>
                  <th className={th}>#</th>
                  <th className={th}>Ação</th>
                  <th className={thSort} onClick={() => toggleSort("anos")}>
                    Anos <SortIcon col="anos" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("real_historico_anual")} title="Retorno real a.a. no histórico usado">
                    Real histórico <SortIcon col="real_historico_anual" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("mediana_real_anual")} title={`Retorno real a.a. mediano em ${horizonte} anos`}>
                    Mediana real a.a. <SortIcon col="mediana_real_anual" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("p5_real_anual")} title="5% dos futuros ficam abaixo disso">
                    Cenário ruim <SortIcon col="p5_real_anual" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("p95_real_anual")} title="5% dos futuros ficam acima disso">
                    Cenário bom <SortIcon col="p95_real_anual" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("prob_ganhar_inflacao")}>
                    Ganhar da inflação <SortIcon col="prob_ganhar_inflacao" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("prob_dobrar_real")} title="Chance de dobrar em termos reais">
                    Dobrar <SortIcon col="prob_dobrar_real" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("prob_queda_30")} title="Chance de cair 30% ou mais do pico no caminho">
                    Queda ≥ 30% <SortIcon col="prob_queda_30" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("dy_esperado")}>
                    DY <SortIcon col="dy_esperado" />
                  </th>
                </tr>
              </thead>
              <tbody>
                {ordenadas.map((e, i) => (
                  <Fragment key={e.ticker}>
                    <tr
                      className="border-b border-gray-800/60 hover:bg-gray-800/40 cursor-pointer"
                      onClick={() => setAberto((a) => (a === e.ticker ? null : e.ticker))}
                    >
                      <td className={`${td} text-gray-500`}>
                        {aberto === e.ticker ? <ChevronDown className="w-3 h-3 inline" /> : <ChevronRight className="w-3 h-3 inline" />}{" "}
                        {i + 1}
                      </td>
                      <td className={td}>
                        <Link
                          to={`/acao/${e.ticker}`}
                          onClick={(ev) => ev.stopPropagation()}
                          className="font-semibold text-white hover:text-green-400"
                        >
                          {e.ticker}
                        </Link>
                        {e.aprovado_graham && <span className="ml-1 text-[10px] text-green-400">Graham</span>}
                        <div className="text-xs text-gray-500 max-w-[150px] truncate">{e.company_name ?? e.setor}</div>
                      </td>
                      <td className={`${td} text-gray-400`} title={`${e.ano_inicio}–${e.ano_fim}`}>{e.anos}</td>
                      <td className={td} style={{ color: pctColor(e.real_historico_anual) }}>
                        {formatPercent(e.real_historico_anual)}
                      </td>
                      <td className={`${td} font-semibold`} style={{ color: pctColor(e.mediana_real_anual) }}>
                        {formatPercent(e.mediana_real_anual)}
                      </td>
                      <td className={td} style={{ color: pctColor(e.p5_real_anual) }}>{formatPercent(e.p5_real_anual)}</td>
                      <td className={td} style={{ color: pctColor(e.p95_real_anual) }}>{formatPercent(e.p95_real_anual)}</td>
                      <td className={td} style={{ color: chanceColor(e.prob_ganhar_inflacao, 80, 60) }}>
                        {formatPercent(e.prob_ganhar_inflacao)}
                      </td>
                      <td className={`${td} text-gray-300`}>{formatPercent(e.prob_dobrar_real)}</td>
                      <td className={td} style={{ color: chanceColor(e.prob_queda_30, 30, 60, false) }}>
                        {formatPercent(e.prob_queda_30)}
                      </td>
                      <td className={`${td} text-gray-300`}>{formatPercent(e.dy_esperado)}</td>
                    </tr>
                    {aberto === e.ticker && (
                      <tr className="border-b border-gray-800/60">
                        <td colSpan={11}>
                          <Detalhe e={e} anos={anos} horizonte={horizonte} inflacao={inflacao} semente={semente} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
