import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Dice5,
  Download,
  History,
  Info,
  Loader2,
  RefreshCw,
  TrendingUp,
  Upload,
  XCircle,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  useAvaliarSwing,
  useRefreshSwing,
  useSwingDetalhe,
  useSwingRanking,
  useSwingStatus,
  useSwingTeste,
} from "../hooks/useSwingTrade";
import { formatBRL, formatLargeNumber, formatPercent } from "../lib/formatters";
import { baixarCsvSwing, lerCsvSwing } from "../lib/swingCsv";
import type { SwingEntry, SwingParams, SwingResumo, SwingTrade, VolSwing } from "../types";

type SortKey =
  | "preco_base"
  | "volume_medio"
  | "retorno_1m"
  | "p50"
  | "p5"
  | "p95"
  | "prob_alta"
  | "prob_tocar_alvo"
  | "prob_tocar_stop"
  | "prob_alvo_antes_stop"
  | "vol_anual_recente"
  | "liquido_mediano"
  | "prob_pagar_imposto";
type SortDir = "asc" | "desc";

// Botões "Ordenar por": vários marcados = média das posições em cada critério
const PRESETS: { label: string; key: SortKey; dir: SortDir }[] = [
  { label: "Mediana do período", key: "p50", dir: "desc" },
  { label: "Cenário ruim (5%)", key: "p5", dir: "desc" },
  { label: "Chance de alta", key: "prob_alta", dir: "desc" },
  { label: "Alvo antes do stop", key: "prob_alvo_antes_stop", dir: "desc" },
  { label: "Chance de tocar o alvo", key: "prob_tocar_alvo", dir: "desc" },
  { label: "Menor chance de stop", key: "prob_tocar_stop", dir: "asc" },
  { label: "Líquido mediano (R$)", key: "liquido_mediano", dir: "desc" },
  { label: "Menor chance de pagar IR", key: "prob_pagar_imposto", dir: "asc" },
];
const CHAVE_VALOR = "b3_swing_valor";
const PADRAO = [PRESETS[0].label, PRESETS[1].label];

const HORIZONTES = [
  { v: 5, label: "1 sem." },
  { v: 10, label: "2 sem." },
  { v: 21, label: "1 mês" },
  { v: 42, label: "2 meses" },
];
const HISTORICOS = [
  { v: 1, label: "1 ano" },
  { v: 2, label: "2 anos" },
  { v: 3, label: "3 anos" },
];

function compara(key: SortKey, dir: SortDir, a: SwingEntry, b: SwingEntry): number {
  const av = a[key];
  const bv = b[key];
  if (av === null) return bv === null ? 0 : 1;
  if (bv === null) return -1;
  return dir === "asc" ? av - bv : bv - av;
}

function rankCombinado(entries: SwingEntry[], criterios: { key: SortKey; dir: SortDir }[]): Map<string, number> {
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

function pctColor(v: number | null): string {
  if (v === null) return "#6b7280";
  return v >= 0 ? "#4ade80" : "#f87171";
}

function chanceColor(v: number, bom: number, ruim: number, maiorMelhor = true): string {
  const ok = maiorMelhor ? v >= bom : v <= bom;
  const mal = maiorMelhor ? v < ruim : v > ruim;
  return ok ? "#4ade80" : mal ? "#f87171" : "#facc15";
}

function dataBR(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

function NumberFilter({
  label,
  value,
  onChange,
  description,
  placeholder = "Sem filtro",
  step = "0.5",
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  description?: string;
  placeholder?: string;
  step?: string;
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

function Botoes<T extends string | number>({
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
          key={String(o.v)}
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

/** Leque de preços dia a dia de uma ação, com os últimos 3 meses antes. */
function Detalhe({ e, params, largura }: { e: SwingEntry; params: SwingParams; largura: number | null }) {
  const { data, isLoading } = useSwingDetalhe(e.ticker, params);
  const pontos = useMemo(() => {
    if (!data) return [];
    const real = new Map(data.realizado.map((r) => [r.data, r.preco]));
    return [
      ...data.passado.map((p, i) => {
        const ultimo = i === data.passado.length - 1;
        return {
          data: p.data,
          preco: p.preco,
          ...(ultimo
            ? {
                faixa90: [p.preco, p.preco] as [number, number],
                faixa50: [p.preco, p.preco] as [number, number],
                mediana: p.preco,
                realizado: data.realizado.length ? p.preco : undefined,
              }
            : {}),
        };
      }),
      ...data.futuro.map((f, k) => ({
        data: f.data,
        faixa90: [f.p5, f.p95] as [number, number],
        faixa50: [f.p25, f.p75] as [number, number],
        mediana: f.p50,
        realizado: data.realizado[k]?.preco ?? real.get(f.data),
      })),
    ];
  }, [data]);

  const alvo = e.preco_base * (1 + params.alvo / 100);
  const stop = e.preco_base * (1 - params.stop / 100);

  return (
    // Com a tabela mais larga que a tela, o detalhe fica preso à esquerda na largura visível
    <div
      className="px-4 py-4 bg-gray-950/60 grid md:grid-cols-[2fr_1fr] gap-6 sticky left-0"
      style={largura ? { width: largura } : undefined}
    >
      <div>
        <p className="text-xs text-gray-400 mb-2">
          Últimos 3 meses e os próximos {params.horizonte} pregões de {e.ticker}. Faixa clara = 90% dos futuros; escura
          = 50%; linha verde = mediana; tracejadas = alvo e stop.
          {data?.realizado.length ? " Linha azul = o que aconteceu de fato." : ""}
        </p>
        {isLoading || !data ? (
          <div className="h-56 flex items-center justify-center text-gray-500 text-sm">
            <Loader2 className="w-4 h-4 animate-spin mr-2" /> Simulando...
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <ComposedChart data={pontos} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#1f2937" strokeDasharray="3 3" />
              <XAxis dataKey="data" stroke="#6b7280" fontSize={11} tickFormatter={(d: string) => dataBR(d).slice(0, 5)} minTickGap={30} />
              <YAxis
                stroke="#6b7280"
                fontSize={11}
                domain={["auto", "auto"]}
                tickFormatter={(v: number) => `R$ ${v.toFixed(v < 10 ? 2 : 0)}`}
                width={68}
              />
              <Tooltip
                contentStyle={{ background: "#111827", border: "1px solid #374151", fontSize: 12 }}
                labelFormatter={(d: string) => dataBR(d)}
                formatter={(v: number | [number, number], nome: string) => {
                  const txt = Array.isArray(v) ? `${formatBRL(v[0])} a ${formatBRL(v[1])}` : formatBRL(v);
                  const rotulos: Record<string, string> = {
                    faixa90: "90% dos futuros",
                    faixa50: "50% dos futuros",
                    mediana: "Mediana",
                    preco: "Preço",
                    realizado: "Aconteceu",
                  };
                  return [txt, rotulos[nome] ?? nome];
                }}
              />
              <ReferenceLine y={alvo} stroke="#4ade80" strokeDasharray="4 4" />
              <ReferenceLine y={stop} stroke="#f87171" strokeDasharray="4 4" />
              <Area dataKey="faixa90" stroke="none" fill="#16a34a" fillOpacity={0.15} isAnimationActive={false} />
              <Area dataKey="faixa50" stroke="none" fill="#16a34a" fillOpacity={0.35} isAnimationActive={false} />
              <Line dataKey="preco" stroke="#e5e7eb" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              <Line dataKey="mediana" stroke="#4ade80" strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="realizado" stroke="#60a5fa" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="text-xs text-gray-400 space-y-1.5">
        <p>
          <span className="text-gray-500">Preço em {dataBR(e.data_base)}:</span> {formatBRL(e.preco_base)}
        </p>
        <p>
          <span className="text-gray-500">Em ~{dataBR(e.data_alvo)} (mediana):</span>{" "}
          {formatBRL(e.preco_base * (1 + e.p50 / 100))}
        </p>
        <p>
          <span className="text-gray-500">Faixa de 90%:</span> {formatBRL(e.preco_base * (1 + e.p5 / 100))} a{" "}
          {formatBRL(e.preco_base * (1 + e.p95 / 100))}
        </p>
        <p>
          <span className="text-gray-500">Faixa de 50%:</span> {formatPercent(e.p25)} a {formatPercent(e.p75)}
        </p>
        <p>
          <span className="text-gray-500">Alvo {formatBRL(alvo)}:</span> toca em {formatPercent(e.prob_tocar_alvo)}, fecha
          acima em {formatPercent(e.prob_acima_alvo)}
        </p>
        <p>
          <span className="text-gray-500">Stop {formatBRL(stop)}:</span> toca em {formatPercent(e.prob_tocar_stop)}, fecha
          abaixo em {formatPercent(e.prob_abaixo_stop)}
        </p>
        {e.valor !== null && e.liquido_mediano !== null && (
          <div className="border border-gray-800 rounded-lg p-2 my-1 space-y-1">
            <p className="text-gray-300">Trade de {formatBRL(e.valor)}, no cenário mediano:</p>
            <p>
              <span className="text-gray-500">Lucro bruto (já sem custos):</span> {formatBRL(e.lucro_mediano)}
            </p>
            <p>
              <span className="text-gray-500">Imposto (15%):</span> {formatBRL(e.imposto_mediano)} ·{" "}
              <span className="text-gray-500">em média:</span> {formatBRL(e.imposto_medio)}
            </p>
            <p>
              <span className="text-gray-500">Líquido:</span>{" "}
              <span className="font-semibold" style={{ color: pctColor(e.liquido_mediano) }}>
                {formatBRL(e.liquido_mediano)}
              </span>{" "}
              ({formatPercent(e.retorno_liquido_mediano)})
            </p>
            <p>
              <span className="text-gray-500">Faixa de 90% do líquido:</span> {formatBRL(e.liquido_p5)} a{" "}
              {formatBRL(e.liquido_p95)}
            </p>
            <p>
              <span className="text-gray-500">Chance de pagar IR:</span> {formatPercent(e.prob_pagar_imposto)} ·{" "}
              <span className="text-gray-500">de lucro líquido:</span> {formatPercent(e.prob_lucro_liquido)}
            </p>
            <p>
              <span className="text-gray-500">Custos (compra + venda):</span> {formatBRL(e.custos_medios)}
            </p>
          </div>
        )}
        <p>
          <span className="text-gray-500">Volatilidade a.a.:</span> {formatPercent(e.vol_anual_recente)} hoje ·{" "}
          {formatPercent(e.vol_anual_historica)} no histórico
        </p>
        <p>
          <span className="text-gray-500">Último mês / 3 meses:</span>{" "}
          <span style={{ color: pctColor(e.retorno_1m) }}>{formatPercent(e.retorno_1m)}</span> /{" "}
          <span style={{ color: pctColor(e.retorno_3m) }}>{formatPercent(e.retorno_3m)}</span>
        </p>
        <p>
          <span className="text-gray-500">Histórico usado:</span> {e.dias_historico} pregões
        </p>
        <Link to={`/acao/${e.ticker}`} className="inline-block pt-1 text-green-400 hover:underline">
          Ver página da ação →
        </Link>
      </div>
    </div>
  );
}

function Cartao({ titulo, valor, detalhe, cor }: { titulo: string; valor: string; detalhe?: string; cor?: string }) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-3">
      <p className="text-xs text-gray-500">{titulo}</p>
      <p className="text-xl font-semibold mt-0.5" style={{ color: cor ?? "#f3f4f6" }}>
        {valor}
      </p>
      {detalhe && <p className="text-xs text-gray-500 mt-0.5">{detalhe}</p>}
    </div>
  );
}

/** Cor de "quão perto do esperado" uma taxa ficou. */
function corCobertura(obs: number | null, esperado: number): string {
  if (obs === null) return "#6b7280";
  const d = Math.abs(obs - esperado);
  return d <= 5 ? "#4ade80" : d <= 12 ? "#facc15" : "#f87171";
}

function ResumoAvaliacao({ r, rotuloTop }: { r: SwingResumo; rotuloTop: string }) {
  if (!r.n) return <p className="text-sm text-gray-400">Nenhuma ação com cotação depois da data base ainda.</p>;
  const maxFaixa = Math.max(...r.faixas.map((f) => Math.max(f.esperado, f.observado)), 1);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Cartao
          titulo="Caíram na faixa de 90%"
          valor={formatPercent(r.dentro_90)}
          detalhe="O esperado é 90%"
          cor={corCobertura(r.dentro_90, 90)}
        />
        <Cartao
          titulo="Caíram na faixa de 50%"
          valor={formatPercent(r.dentro_50)}
          detalhe="O esperado é 50%"
          cor={corCobertura(r.dentro_50, 50)}
        />
        <Cartao
          titulo="Acerto da direção"
          valor={formatPercent(r.acerto_direcao)}
          detalhe={`Chance de alta ≥ 50% e subiu, ou < 50% e caiu. Subiram ${formatPercent(r.subiram)}`}
          cor={chanceColor(r.acerto_direcao ?? 0, 55, 50)}
        />
        <Cartao
          titulo="Erro da chance de alta (Brier)"
          valor={(r.brier ?? 0).toFixed(3).replace(".", ",")}
          detalhe={`Menor é melhor. Chutar 50% sempre dá 0,250`}
          cor={(r.brier ?? 1) < 0.25 ? "#4ade80" : "#f87171"}
        />
        <Cartao
          titulo={rotuloTop}
          valor={formatPercent(r.retorno_top)}
          detalhe={`Média de todas: ${formatPercent(r.retorno_medio)}${
            r.retorno_ibov !== null ? ` · Ibovespa: ${formatPercent(r.retorno_ibov)}` : ""
          }`}
          cor={pctColor(r.retorno_top)}
        />
        <Cartao
          titulo="Ranking × resultado (correlação)"
          valor={r.correlacao_ranking === null ? "—" : r.correlacao_ranking.toFixed(2).replace(".", ",")}
          detalhe="Mediana prevista × retorno real, por posição. 0 = o ranking não ajudou; 1 = acertou a ordem"
          cor={(r.correlacao_ranking ?? 0) > 0.1 ? "#4ade80" : (r.correlacao_ranking ?? 0) < -0.1 ? "#f87171" : "#facc15"}
        />
        <Cartao
          titulo="Tocaram o alvo"
          valor={formatPercent(r.tocaram_alvo)}
          detalhe={`Previsto em média: ${formatPercent(r.prob_tocar_alvo_media)}`}
        />
        <Cartao
          titulo="Retorno real médio"
          valor={formatPercent(r.retorno_medio)}
          detalhe={`Mediana prevista em média: ${formatPercent(r.retorno_previsto_medio)}`}
          cor={pctColor(r.retorno_medio)}
        />
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <p className="text-sm text-gray-300 mb-1">Em que parte da simulação o resultado real caiu</p>
          <p className="text-xs text-gray-500 mb-3">
            Se as simulações estão bem calibradas, as barras verdes ficam perto das cinzas. Muito nas pontas = o mercado
            andou mais do que a simulação previa.
          </p>
          <div className="space-y-1.5">
            {r.faixas.map((f) => (
              <div key={f.faixa} className="flex items-center gap-2 text-xs">
                <span className="w-16 text-gray-400">{f.faixa}</span>
                <div className="flex-1 space-y-0.5">
                  <div className="h-2 bg-gray-600 rounded" style={{ width: `${(f.esperado / maxFaixa) * 100}%` }} />
                  <div className="h-2 bg-green-500 rounded" style={{ width: `${(f.observado / maxFaixa) * 100}%` }} />
                </div>
                <span className="w-24 text-right text-gray-400">
                  {formatPercent(f.observado, 0)} <span className="text-gray-600">({f.esperado}%)</span>
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <p className="text-sm text-gray-300 mb-1">Calibração da chance de alta</p>
          <p className="text-xs text-gray-500 mb-3">
            Das ações a que a simulação deu, por exemplo, 60% de chance de alta, cerca de 60% deveriam ter subido.
          </p>
          <table className="w-full text-xs">
            <thead>
              <tr className="text-gray-500">
                <th className="text-left py-1">Chance prevista</th>
                <th className="text-right">Ações</th>
                <th className="text-right">Prevista média</th>
                <th className="text-right">Subiram de fato</th>
              </tr>
            </thead>
            <tbody>
              {r.calibracao.map((c) => (
                <tr key={c.faixa} className="border-t border-gray-800 text-gray-300">
                  <td className="py-1">{c.faixa}</td>
                  <td className="text-right">{c.n}</td>
                  <td className="text-right">{formatPercent(c.prob_media)}</td>
                  <td className="text-right">{formatPercent(c.subiram)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Avaliar({ top }: { top: number }) {
  const input = useRef<HTMLInputElement>(null);
  const avaliar = useAvaliarSwing();
  const [erro, setErro] = useState<string | null>(null);
  const [arquivo, setArquivo] = useState<string | null>(null);
  const [verTodas, setVerTodas] = useState(false);
  const dados = avaliar.data;

  async function enviar(file: File) {
    setErro(null);
    setArquivo(file.name);
    try {
      const previsoes = lerCsvSwing(await file.text());
      avaliar.mutate({ previsoes, top });
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  }

  const linhas = dados?.linhas ?? [];
  const comLiquido = linhas.some((l) => l.liquido_real !== undefined && l.liquido_real !== null);
  const valorArquivo = linhas.find((l) => l.valor)?.valor ?? null;
  const somaLiquido = (ls: typeof linhas) => ls.reduce((s, l) => s + (l.liquido_real ?? 0), 0);
  const avaliadas = linhas.filter((l) => !l.sem_dado);
  const topLinhas = [...avaliadas].sort((a, b) => (a.posicao ?? 1e9) - (b.posicao ?? 1e9)).slice(0, top);
  const pendentes = linhas.filter((l) => !l.sem_dado && !l.completo).length;
  const visiveis = verTodas ? linhas : linhas.slice(0, 30);

  return (
    <section className="bg-gray-900/40 border border-gray-800 rounded-xl p-4 space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <Upload className="w-5 h-5 text-green-400" /> Avaliar uma simulação baixada
          </h2>
          <p className="text-sm text-gray-500 mt-1 max-w-3xl">
            Depois do período, envie o CSV que você baixou no botão "Baixar simulação". O app busca as cotações de agora
            no Yahoo e mostra se o que aconteceu ficou dentro das faixas, se a chance de alta acertou e se as primeiras do
            seu arquivo renderam mais que a média. Se o período ainda não terminou, compara até o último pregão.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={input}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) enviar(f);
              e.target.value = "";
            }}
          />
          <button
            onClick={() => input.current?.click()}
            disabled={avaliar.isPending}
            className="flex items-center gap-2 bg-green-700 hover:bg-green-600 disabled:opacity-60 text-white text-sm px-4 py-2 rounded-lg font-medium"
          >
            {avaliar.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            {avaliar.isPending ? "Buscando cotações..." : "Enviar CSV"}
          </button>
        </div>
      </div>

      {erro && <p className="text-red-400 text-sm">{erro}</p>}
      {avaliar.error && <p className="text-red-400 text-sm">{String(avaliar.error)}</p>}

      {dados && (
        <>
          <p className="text-sm text-gray-400">
            <strong className="text-gray-200">{arquivo}</strong>: {linhas.length} ações simuladas em{" "}
            {dataBR(dados.data_base)} para {dados.horizonte} pregões.{" "}
            {pendentes > 0
              ? `${pendentes} ainda não completaram o período: resultado parcial até o último pregão.`
              : `Período completo.`}
            {dados.resumo.sem_dado > 0 && ` ${dados.resumo.sem_dado} sem cotação depois da data base.`}
          </p>
          <ResumoAvaliacao r={dados.resumo} rotuloTop={`${dados.resumo.top} primeiras do arquivo`} />
          {comLiquido && valorArquivo !== null && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Cartao
                titulo={`Líquido de ${formatBRL(valorArquivo)} em cada uma das ${topLinhas.length} primeiras`}
                valor={formatBRL(somaLiquido(topLinhas))}
                detalhe={`Média por trade: ${formatBRL(somaLiquido(topLinhas) / Math.max(1, topLinhas.length))}`}
                cor={pctColor(somaLiquido(topLinhas))}
              />
              <Cartao
                titulo="Imposto que essas pagariam"
                valor={formatBRL(topLinhas.reduce((s, l) => s + (l.imposto_real ?? 0), 0))}
                detalhe="Cada trade sozinho no mês (com várias, as vendas somam e a isenção some)"
              />
              <Cartao
                titulo="Líquido médio por trade (todas)"
                valor={formatBRL(somaLiquido(avaliadas) / Math.max(1, avaliadas.length))}
                cor={pctColor(somaLiquido(avaliadas))}
              />
            </div>
          )}

          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-gray-800 text-xs text-gray-400">
                <tr>
                  <th className="px-2 py-2 text-left">#</th>
                  <th className="px-2 py-2 text-left">Ação</th>
                  <th className="px-2 py-2 text-left">Mediana prevista</th>
                  <th className="px-2 py-2 text-left">Faixa de 90%</th>
                  <th className="px-2 py-2 text-left">Aconteceu</th>
                  <th className="px-2 py-2 text-left">Máx. / mín. no caminho</th>
                  <th className="px-2 py-2 text-left" title="Percentil da simulação onde o resultado real caiu">
                    Onde caiu
                  </th>
                  <th className="px-2 py-2 text-left">Chance de alta</th>
                  <th className="px-2 py-2 text-left">Na faixa de 90%</th>
                  {comLiquido && <th className="px-2 py-2 text-left">Líquido real (R$)</th>}
                </tr>
              </thead>
              <tbody>
                {visiveis.map((l, i) => (
                  <tr key={`${l.ticker}-${i}`} className="border-b border-gray-800/60">
                    <td className="px-2 py-1.5 text-gray-500">{l.posicao ?? i + 1}</td>
                    <td className="px-2 py-1.5 font-semibold text-white">{l.ticker}</td>
                    <td className="px-2 py-1.5" style={{ color: pctColor(l.p50) }}>{formatPercent(l.p50)}</td>
                    <td className="px-2 py-1.5 text-gray-400">
                      {formatPercent(l.p5)} a {formatPercent(l.p95)}
                    </td>
                    {l.sem_dado ? (
                      <td colSpan={comLiquido ? 6 : 5} className="px-2 py-1.5 text-gray-500">
                        Sem cotação depois da data base
                      </td>
                    ) : (
                      <>
                        <td className="px-2 py-1.5 font-semibold" style={{ color: pctColor(l.retorno_real) }}>
                          {formatPercent(l.retorno_real)}
                          {!l.completo && <span className="text-xs text-gray-500 font-normal"> ({l.dias} pregões)</span>}
                        </td>
                        <td className="px-2 py-1.5 text-gray-400">
                          {formatPercent(l.maximo_real)} / {formatPercent(l.minimo_real)}
                        </td>
                        <td className="px-2 py-1.5 text-gray-300">{l.faixa}</td>
                        <td className="px-2 py-1.5 text-gray-300">
                          {formatPercent(l.prob_alta, 0)} {l.subiu ? "↑" : "↓"}
                        </td>
                        <td className="px-2 py-1.5">
                          {l.dentro_90 ? (
                            <CheckCircle2 className="w-4 h-4 text-green-400" />
                          ) : (
                            <XCircle className="w-4 h-4 text-red-400" />
                          )}
                        </td>
                        {comLiquido && (
                          <td className="px-2 py-1.5" style={{ color: pctColor(l.liquido_real ?? null) }}>
                            {formatBRL(l.liquido_real ?? null)}
                            {(l.imposto_real ?? 0) > 0 && (
                              <span className="text-xs text-gray-500"> (IR {formatBRL(l.imposto_real ?? null)})</span>
                            )}
                          </td>
                        )}
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {linhas.length > 30 && (
            <button onClick={() => setVerTodas((v) => !v)} className="text-xs text-green-400 hover:underline">
              {verTodas ? "Mostrar só as 30 primeiras" : `Mostrar todas as ${linhas.length}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function TestePassado({ params, volumeMinimo, top }: { params: SwingParams; volumeMinimo: number; top: number }) {
  const teste = useSwingTeste();
  const d = teste.data;
  return (
    <section className="bg-gray-900/40 border border-gray-800 rounded-xl p-4 space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <History className="w-5 h-5 text-green-400" /> Teste no passado (últimos 12 meses)
          </h2>
          <p className="text-sm text-gray-500 mt-1 max-w-3xl">
            Sem esperar um mês: para cada um dos últimos 12 períodos de {params.horizonte} pregões, simula todas as ações
            com volume médio ≥ {formatLargeNumber(volumeMinimo)}/dia usando só os dados até aquela data, ranqueia pela
            mediana e confere o que aconteceu. Usa as mesmas opções da tabela acima.
          </p>
        </div>
        <button
          onClick={() => teste.mutate({ ...params, volume_minimo: volumeMinimo, top })}
          disabled={teste.isPending}
          className="flex items-center gap-2 border border-green-700 text-green-300 hover:bg-green-900/40 disabled:opacity-60 text-sm px-4 py-2 rounded-lg"
        >
          {teste.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <History className="w-4 h-4" />}
          {teste.isPending ? "Testando..." : "Rodar teste"}
        </button>
      </div>
      {teste.error && <p className="text-red-400 text-sm">{String(teste.error)}</p>}
      {d && d.periodos.length === 0 && (
        <p className="text-sm text-gray-400">Histórico diário curto demais. Clique em Atualizar cotações.</p>
      )}
      {d && d.periodos.length > 0 && (
        <>
          <ResumoAvaliacao
            r={d.geral}
            rotuloTop={`${top} primeiras pela mediana (média por mês)`}
          />
          <p className="text-xs text-gray-500">
            As {top} primeiras renderam mais que a média de todas em {d.geral.meses_top_ganhou_media} de{" "}
            {d.periodos.length} períodos.
          </p>
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-gray-800 text-xs text-gray-400">
                <tr>
                  <th className="px-2 py-2 text-left">Início</th>
                  <th className="px-2 py-2 text-left">Ações</th>
                  <th className="px-2 py-2 text-left">Na faixa de 90%</th>
                  <th className="px-2 py-2 text-left">Na faixa de 50%</th>
                  <th className="px-2 py-2 text-left">Subiram</th>
                  <th className="px-2 py-2 text-left">Acerto da direção</th>
                  <th className="px-2 py-2 text-left">{top} primeiras</th>
                  <th className="px-2 py-2 text-left">Média</th>
                  <th className="px-2 py-2 text-left">Ibovespa</th>
                  <th className="px-2 py-2 text-left">Correlação</th>
                </tr>
              </thead>
              <tbody>
                {d.periodos.map((p) => (
                  <tr key={p.data_base} className="border-b border-gray-800/60 text-gray-300">
                    <td className="px-2 py-1.5">{dataBR(p.data_base)}</td>
                    <td className="px-2 py-1.5">{p.n}</td>
                    <td className="px-2 py-1.5" style={{ color: corCobertura(p.dentro_90, 90) }}>
                      {formatPercent(p.dentro_90, 0)}
                    </td>
                    <td className="px-2 py-1.5" style={{ color: corCobertura(p.dentro_50, 50) }}>
                      {formatPercent(p.dentro_50, 0)}
                    </td>
                    <td className="px-2 py-1.5">{formatPercent(p.subiram, 0)}</td>
                    <td className="px-2 py-1.5">{formatPercent(p.acerto_direcao, 0)}</td>
                    <td className="px-2 py-1.5" style={{ color: pctColor(p.retorno_top) }}>{formatPercent(p.retorno_top)}</td>
                    <td className="px-2 py-1.5" style={{ color: pctColor(p.retorno_medio) }}>{formatPercent(p.retorno_medio)}</td>
                    <td className="px-2 py-1.5" style={{ color: pctColor(p.retorno_ibov) }}>{formatPercent(p.retorno_ibov)}</td>
                    <td className="px-2 py-1.5">
                      {p.correlacao_ranking === null ? "—" : p.correlacao_ranking.toFixed(2).replace(".", ",")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

export default function SwingTrade() {
  const [horizonte, setHorizonte] = useState(21);
  const [anos, setAnos] = useState(2);
  const [vol, setVol] = useState<VolSwing>("recente");
  const [alvo, setAlvo] = useState<number | null>(5);
  const [stop, setStop] = useState<number | null>(5);
  const [semente, setSemente] = useState(0);
  const [dataBase, setDataBase] = useState("");
  const [volumeMin, setVolumeMin] = useState<number | null>(1);
  const [altaMin, setAltaMin] = useState<number | null>(null);
  const [medianaMin, setMedianaMin] = useState<number | null>(null);
  const [apenasGraham, setApenasGraham] = useState(false);
  const [top, setTop] = useState(20);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir } | null>(null);
  const [criterios, setCriterios] = useState<string[]>(PADRAO);
  const [aberto, setAberto] = useState<string | null>(null);
  const caixaTabela = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState<number | null>(null);
  useEffect(() => {
    const el = caixaTabela.current;
    if (!el) return;
    const obs = new ResizeObserver(() => setLargura(el.clientWidth));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  const [valorTrade, setValorTrade] = useState<number | null>(() => {
    const salvo = localStorage.getItem(CHAVE_VALOR);
    if (salvo === null) return 20000;
    const v = parseFloat(salvo);
    return Number.isNaN(v) ? null : v;
  });
  const [outrasVendas, setOutrasVendas] = useState<number | null>(null);
  const [custoPct, setCustoPct] = useState<number | null>(0.03);
  const [corretagem, setCorretagem] = useState<number | null>(null);
  useEffect(() => localStorage.setItem(CHAVE_VALOR, valorTrade === null ? "" : String(valorTrade)), [valorTrade]);
  const trade: SwingTrade = {
    valor: valorTrade && valorTrade > 0 ? valorTrade : null,
    outras_vendas: Math.max(0, outrasVendas ?? 0),
    custo_pct: Math.max(0, custoPct ?? 0),
    corretagem: Math.max(0, corretagem ?? 0),
  };
  const comValor = trade.valor !== null;

  const params: SwingParams = {
    horizonte,
    anos,
    vol,
    alvo: alvo && alvo > 0 ? alvo : 5,
    stop: stop && stop > 0 ? stop : 5,
    semente,
    data_base: dataBase || null,
  };
  const { data: status } = useSwingStatus();
  const refresh = useRefreshSwing();
  const isRefreshing = status?.running || refresh.isPending;
  const temDados = (status?.cached_count ?? 0) > 0;
  const { data, isLoading, isFetching, error } = useSwingRanking(params, trade, temDados);

  const filtradas = useMemo(
    () =>
      (data?.itens ?? []).filter(
        (e) =>
          (volumeMin === null || e.volume_medio >= volumeMin * 1e6) &&
          (altaMin === null || e.prob_alta >= altaMin) &&
          (medianaMin === null || e.p50 >= medianaMin) &&
          (!apenasGraham || e.aprovado_graham),
      ),
    [data, volumeMin, altaMin, medianaMin, apenasGraham],
  );

  const presets = PRESETS.filter((p) => comValor || (p.key !== "liquido_mediano" && p.key !== "prob_pagar_imposto"));
  const ativos = presets.filter((p) => criterios.includes(p.label));
  const media = useMemo(
    () => rankCombinado(filtradas, ativos.length ? ativos : [PRESETS[0]]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtradas, criterios],
  );
  const ordenadas = useMemo(() => {
    if (sort) return [...filtradas].sort((a, b) => compara(sort.key, sort.dir, a, b));
    return [...filtradas].sort((a, b) => (media.get(a.ticker) ?? 0) - (media.get(b.ticker) ?? 0) || b.p50 - a.p50);
  }, [filtradas, sort, media]);

  function toggleSort(key: SortKey) {
    setSort((prev) =>
      prev?.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : {
            key,
            dir: key === "prob_tocar_stop" || key === "vol_anual_recente" || key === "prob_pagar_imposto" ? "asc" : "desc",
          },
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
  const base = data?.itens[0];
  const metodo = `${data?.simulacoes ?? 10000} futuros; ${anos} ano(s) de histórico; volatilidade ${vol}; semente ${semente}`;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="w-6 h-6 text-green-400" />
            <h1 className="text-2xl font-bold text-white">Swing trade: os próximos {horizonte} pregões</h1>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            {data && base
              ? `${data.itens.length} ações simuladas · ${data.simulacoes.toLocaleString("pt-BR")} futuros cada · de ${dataBR(
                  base.data_base,
                )} até ~${dataBR(base.data_alvo)}`
              : temDados
                ? "Simulando todas as ações..."
                : "Sem cotações diárias ainda"}
            {status?.ultima_data && ` · cotações até ${dataBR(status.ultima_data)}`}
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
              {status?.running ? `Baixando... ${status.processed}/${status.total}` : "Iniciando..."}
            </>
          ) : (
            <>
              <RefreshCw className="w-4 h-4" />
              Atualizar cotações
            </>
          )}
        </button>
      </div>

      <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 text-sm text-gray-400 flex gap-3">
        <Info className="w-5 h-5 text-green-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p>
            Cada ação é simulada sozinha com <strong className="text-gray-200">dias reais</strong> do seu histórico
            recente: os futuros são montados com trechos de pregões seguidos (5 em média), ajustados à{" "}
            <strong className="text-gray-200">volatilidade de hoje</strong>, e com a incerteza da média. Retorno total
            (preço ajustado por proventos).
          </p>
          <p>
            <strong className="text-gray-200">Tocar o alvo / stop</strong> = o fechamento de algum dia do período chega lá.{" "}
            <strong className="text-gray-200">Alvo antes do stop</strong> = chega no alvo antes de bater no stop.
          </p>
          <p>
            Fluxo: <strong className="text-gray-200">baixe a simulação</strong> (CSV) hoje, e daqui a um mês{" "}
            <strong className="text-gray-200">envie o arquivo</strong> no fim da página para ver se fechou. O teste no
            passado faz o mesmo para os últimos 12 meses na hora.
          </p>
          <p>
            <strong className="text-gray-200">Imposto</strong> (operação comum de pessoa física): 15% sobre o lucro
            líquido de custos. Fica isento quando o total de <em>vendas</em> de ações no mês é de até R$ 20.000 (conta o
            valor vendido, não o lucro, e somam todas as vendas do mês). Num trade de R$ 20.000, qualquer lucro já faz a
            venda passar do limite. O IRRF de 0,005% retido na venda é descontado do DARF. Prejuízo pode ser compensado
            em lucros futuros (não entra aqui). Fonte:{" "}
            <a
              href="https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/pagamento/renda-variavel/bolsa-de-valores-1/isencoes"
              target="_blank"
              rel="noreferrer"
              className="text-green-400 hover:underline"
            >
              Receita Federal
            </a>
            .
          </p>
          <p className="text-gray-500">
            Em 1 mês o acaso domina: a faixa de resultados importa mais que a mediana. Não é recomendação de compra.
          </p>
        </div>
      </div>

      <div className="flex gap-6 items-start flex-col lg:flex-row">
        <aside className="w-full lg:w-64 shrink-0 bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-4">
          <NumberFilter
            label="Valor do trade (R$)"
            value={valorTrade}
            onChange={setValorTrade}
            step="1000"
            placeholder="Ex.: 20000"
            description="Mostra lucro, imposto e líquido em R$ por ação"
          />
          {comValor && (
            <>
              <NumberFilter
                label="Outras vendas de ações no mês (R$)"
                value={outrasVendas}
                onChange={setOutrasVendas}
                step="1000"
                placeholder="0"
                description="Somam para o limite de isenção de R$ 20 mil"
              />
              <div className="grid grid-cols-2 gap-2">
                <NumberFilter label="Custos (% por ordem)" value={custoPct} onChange={setCustoPct} step="0.01" placeholder="0" />
                <NumberFilter label="Corretagem (R$/ordem)" value={corretagem} onChange={setCorretagem} step="1" placeholder="0" />
              </div>
              <p className="text-xs text-gray-600 -mt-2">Emolumentos da B3 ≈ 0,03%; corretagem zero na maioria das corretoras</p>
            </>
          )}
          <hr className="border-gray-800" />
          <div>
            <p className="text-xs text-gray-400 mb-1">Período simulado</p>
            <Botoes opcoes={HORIZONTES} valor={horizonte} onChange={setHorizonte} />
          </div>
          <div>
            <p className="text-xs text-gray-400 mb-1">Histórico diário usado</p>
            <Botoes opcoes={HISTORICOS} valor={anos} onChange={setAnos} />
          </div>
          <div>
            <p className="text-xs text-gray-400 mb-1">Volatilidade</p>
            <Botoes
              opcoes={[
                { v: "recente" as VolSwing, label: "Ajustada à de hoje" },
                { v: "historica" as VolSwing, label: "Histórica" },
              ]}
              valor={vol}
              onChange={setVol}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <NumberFilter label="Alvo (%)" value={alvo} onChange={setAlvo} placeholder="5" />
            <NumberFilter label="Stop (%)" value={stop} onChange={setStop} placeholder="5" />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Simular a partir de (opcional)</label>
            <input
              type="date"
              value={dataBase}
              max={status?.ultima_data ?? undefined}
              onChange={(e) => setDataBase(e.target.value)}
              className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-1.5 text-sm text-white focus:outline-none focus:border-green-500"
            />
            <p className="text-xs text-gray-600 mt-0.5">
              Em branco = último pregão. Uma data passada simula como se fosse aquele dia (o gráfico mostra o que
              aconteceu).
            </p>
          </div>
          <button
            onClick={() => setSemente((s) => s + 1)}
            className="w-full flex items-center justify-center gap-2 text-xs border border-gray-700 rounded px-3 py-1.5 text-gray-300 hover:text-white"
          >
            <Dice5 className="w-4 h-4" /> Sortear de novo
          </button>

          <hr className="border-gray-800" />

          <NumberFilter
            label="Volume médio mínimo (R$ milhões/dia)"
            value={volumeMin}
            onChange={setVolumeMin}
            description="Últimos 21 pregões. Ações com pouco negócio são difíceis de entrar e sair"
          />
          <NumberFilter label="Chance de alta mínima (%)" value={altaMin} onChange={setAltaMin} />
          <NumberFilter label="Mediana mínima (%)" value={medianaMin} onChange={setMedianaMin} />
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
              {presets.map((p) => (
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
          <NumberFilter
            label="Primeiras N na avaliação"
            value={top}
            onChange={(v) => setTop(v && v >= 1 ? Math.round(v) : 20)}
            step="1"
            description="Quantas do topo comparar com a média"
          />
          <button
            onClick={() => {
              setHorizonte(21);
              setAnos(2);
              setVol("recente");
              setAlvo(5);
              setStop(5);
              setSemente(0);
              setDataBase("");
              setVolumeMin(1);
              setAltaMin(null);
              setMedianaMin(null);
              setApenasGraham(false);
              setTop(20);
              setOutrasVendas(null);
              setCustoPct(0.03);
              setCorretagem(null);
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
                onClick={() => baixarCsvSwing(ordenadas, {
                    horizonte,
                    alvo: params.alvo,
                    stop: params.stop,
                    metodo,
                    outras_vendas: trade.outras_vendas,
                    custo_pct: trade.custo_pct,
                    corretagem: trade.corretagem,
                  })}
                className="flex items-center gap-1 text-sm text-green-400 hover:text-green-300"
                title="Baixa as ações filtradas, na ordem da tabela, para avaliar no fim do período"
              >
                <Download className="w-4 h-4" /> Baixar simulação (CSV)
              </button>
            )}
          </div>

          {error && <p className="text-red-400 text-sm mb-3">{String(error)}</p>}
          {status && !temDados && !isRefreshing && (
            <p className="text-gray-400 text-sm mb-3">
              Ainda não há cotações diárias. Clique em <strong>Atualizar cotações</strong> (baixa 5 anos de todas as ações
              do screener, leva 1–2 minutos). Rode antes o Atualizar Dados do screener para ter a lista completa.
            </p>
          )}

          <div ref={caixaTabela} className="bg-gray-900 border border-gray-800 rounded-xl overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-gray-800">
                <tr>
                  <th className={th}>#</th>
                  <th className={th}>Ação</th>
                  <th className={thSort} onClick={() => toggleSort("preco_base")}>
                    Preço <SortIcon col="preco_base" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("volume_medio")} title="Volume financeiro médio por dia">
                    Volume/dia <SortIcon col="volume_medio" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("retorno_1m")} title="Retorno nos últimos 21 pregões">
                    Últ. mês <SortIcon col="retorno_1m" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("p50")} title="Retorno mediano no período simulado">
                    Mediana <SortIcon col="p50" />
                  </th>
                  {comValor && (
                    <th
                      className={thSort}
                      onClick={() => toggleSort("liquido_mediano")}
                      title={`Lucro líquido de custos e imposto no cenário mediano, com ${formatBRL(trade.valor)}`}
                    >
                      Líquido (R$) <SortIcon col="liquido_mediano" />
                    </th>
                  )}
                  {comValor && (
                    <th className={thSort} onClick={() => toggleSort("prob_pagar_imposto")} title="Chance de a venda passar do limite de isenção com lucro">
                      Paga IR <SortIcon col="prob_pagar_imposto" />
                    </th>
                  )}
                  <th className={thSort} onClick={() => toggleSort("p5")} title="5% dos futuros ficam abaixo disso">
                    Ruim (5%) <SortIcon col="p5" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("p95")} title="5% dos futuros ficam acima disso">
                    Bom (95%) <SortIcon col="p95" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("prob_alta")}>
                    Chance de alta <SortIcon col="prob_alta" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("prob_tocar_alvo")} title={`Fechamento chega a +${params.alvo}% em algum dia`}>
                    Toca +{params.alvo}% <SortIcon col="prob_tocar_alvo" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("prob_tocar_stop")} title={`Fechamento chega a −${params.stop}% em algum dia`}>
                    Toca −{params.stop}% <SortIcon col="prob_tocar_stop" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("prob_alvo_antes_stop")}>
                    Alvo antes do stop <SortIcon col="prob_alvo_antes_stop" />
                  </th>
                  <th className={thSort} onClick={() => toggleSort("vol_anual_recente")} title="Volatilidade anualizada de hoje">
                    Vol. <SortIcon col="vol_anual_recente" />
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
                        <div className="text-xs text-gray-500 max-w-[140px] truncate">{e.company_name ?? e.setor}</div>
                      </td>
                      <td className={`${td} text-gray-300`}>{formatBRL(e.preco_base)}</td>
                      <td className={`${td} text-gray-400`}>{formatLargeNumber(e.volume_medio)}</td>
                      <td className={td} style={{ color: pctColor(e.retorno_1m) }}>{formatPercent(e.retorno_1m)}</td>
                      <td className={`${td} font-semibold`} style={{ color: pctColor(e.p50) }}>{formatPercent(e.p50)}</td>
                      {comValor && (
                        <td className={td}>
                          <span className="font-semibold" style={{ color: pctColor(e.liquido_mediano) }}>
                            {formatBRL(e.liquido_mediano)}
                          </span>
                          <div className="text-xs text-gray-500">IR {formatBRL(e.imposto_mediano)}</div>
                        </td>
                      )}
                      {comValor && (
                        <td className={td} style={{ color: chanceColor(e.prob_pagar_imposto ?? 0, 10, 50, false) }}>
                          {formatPercent(e.prob_pagar_imposto, 0)}
                        </td>
                      )}
                      <td className={td} style={{ color: pctColor(e.p5) }}>{formatPercent(e.p5)}</td>
                      <td className={td} style={{ color: pctColor(e.p95) }}>{formatPercent(e.p95)}</td>
                      <td className={td} style={{ color: chanceColor(e.prob_alta, 55, 45) }}>{formatPercent(e.prob_alta)}</td>
                      <td className={`${td} text-gray-300`}>{formatPercent(e.prob_tocar_alvo)}</td>
                      <td className={td} style={{ color: chanceColor(e.prob_tocar_stop, 30, 50, false) }}>
                        {formatPercent(e.prob_tocar_stop)}
                      </td>
                      <td className={td} style={{ color: chanceColor(e.prob_alvo_antes_stop, 55, 45) }}>
                        {formatPercent(e.prob_alvo_antes_stop)}
                      </td>
                      <td className={`${td} text-gray-400`}>{formatPercent(e.vol_anual_recente, 0)}</td>
                    </tr>
                    {aberto === e.ticker && (
                      <tr className="border-b border-gray-800/60">
                        <td colSpan={comValor ? 15 : 13}>
                          <Detalhe e={e} params={params} largura={largura} />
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

      <Avaliar top={top} />
      <TestePassado params={params} volumeMinimo={(volumeMin ?? 0) * 1e6} top={top} />
    </div>
  );
}
