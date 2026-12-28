import { Briefcase, Info, Loader2, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAnalisarCarteira, useAportes, useMontarCarteira, useOtimizarAportes } from "../hooks/useCarteira";
import { useRefreshScreener, useScreener, useScreenerStatus } from "../hooks/useScreener";
import { formatBRL, formatNumber, formatPercent } from "../lib/formatters";
import type { CarteiraItem, CarteiraResponse, EstrategiaCarteira, MontarCarteiraFilters, TestePassado } from "../types";

type Modo = "minhas" | "montar" | "aportes";

// Valor investido (R$) em cada ação; a chave antiga guardava pesos em %
const STORAGE_KEY = "b3_carteira_valores";
const STORAGE_KEY_ANTIGA = "b3_carteira_itens";
// Valor que cada ação recebe ao ser adicionada
const VALOR_POR_ACAO = 10000;

interface ItemValor {
  ticker: string;
  valor: number | null;
  // % do aporte mensal que vai para a ação (aba "Aportes mensais"); vazio = divide o resto
  pctAporte?: number | null;
}

const STORAGE_APORTE = "b3_carteira_aporte";
// 30 = todo o histórico disponível (o Yahoo tem cotações desde 2000)
const ANOS_MAX = 30;
const PERIODOS: [number, string][] = [[5, "5A"], [10, "10A"], [15, "15A"], [20, "20A"], [ANOS_MAX, "Máximo"]];
const HORIZONTES = [5, 10, 20, 30];
const VALOR_EXEMPLO = 10000;
const CORES = ["#3b82f6", "#f59e0b", "#a855f7", "#ec4899", "#14b8a6", "#ef4444", "#84cc16", "#06b6d4", "#f97316", "#8b5cf6"];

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
  horizonte: 10,
  inflacao: null,
  semente: 0,
};

// IPCA esperado fixo digitado na tela (null = Focus do Banco Central), usado nos dois modos
// Semente do sorteio das simulações de Monte Carlo ("Sortear de novo" troca)
const InflacaoContext = createContext<{
  inflacao: number | null;
  setInflacao: (v: number | null) => void;
  semente: number;
  setSemente: (v: number) => void;
}>({
  inflacao: null,
  setInflacao: () => {},
  semente: 0,
  setSemente: () => {},
});

function carregarItens(): ItemValor[] {
  try {
    const salvo = localStorage.getItem(STORAGE_KEY);
    if (salvo) return JSON.parse(salvo) as ItemValor[];
    const antigo = localStorage.getItem(STORAGE_KEY_ANTIGA);
    if (antigo) {
      return (JSON.parse(antigo) as CarteiraItem[]).map((i) => ({ ticker: i.ticker, valor: VALOR_POR_ACAO }));
    }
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

function corRetorno(v: number): string {
  // Verde para alta, vermelho para queda, mais forte quanto maior (satura em ±50%)
  const a = Math.min(Math.abs(v) / 50, 1) * 0.75 + 0.1;
  return v >= 0 ? `rgba(34, 197, 94, ${a})` : `rgba(239, 68, 68, ${a})`;
}

function ComportamentoAcoes({ data }: { data: CarteiraResponse }) {
  const [escalaLog, setEscalaLog] = useState(true);
  const anos = useMemo(() => {
    const todos = new Set<number>();
    data.acoes.forEach((a) => a.historico.forEach((h) => todos.add(h.ano)));
    return [...todos].sort((a, b) => a - b);
  }, [data]);

  // R$ 100 investidos no fim do ano anterior ao primeiro ano com dado de cada série
  const linhas = useMemo(() => {
    if (data.historico.length === 0) return [];
    const inicio = data.historico[0].ano - 1;
    const fim = data.historico[data.historico.length - 1].ano;
    const valores: Record<string, Record<number, number>> = {};
    for (const a of data.acoes) {
      const confiaveis = a.historico.filter((h) => !h.sem_proventos && h.ano > inicio);
      if (confiaveis.length === 0) continue;
      let v = 100;
      const serie: Record<number, number> = { [confiaveis[0].ano - 1]: v };
      for (const h of confiaveis) {
        v *= 1 + h.total / 100;
        serie[h.ano] = v;
      }
      valores[a.ticker] = serie;
    }
    let v = 100;
    const carteira: Record<number, number> = { [inicio]: v };
    for (const h of data.historico) {
      v *= 1 + h.total / 100;
      carteira[h.ano] = v;
    }
    const pontos: Record<string, number | null>[] = [];
    for (let ano = inicio; ano <= fim; ano++) {
      const p: Record<string, number | null> = { ano, Carteira: carteira[ano] ?? null };
      for (const t of Object.keys(valores)) p[t] = valores[t][ano] ?? null;
      pontos.push(p);
    }
    return pontos;
  }, [data]);

  if (anos.length === 0) return null;
  const temSemProventos = data.acoes.some((a) => a.historico.some((h) => h.sem_proventos));
  const tickers = data.acoes.map((a) => a.ticker);

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-4">
      <div className="flex items-baseline justify-between flex-wrap gap-2">
        <h2 className="text-sm font-semibold text-white">
          Comportamento de cada ação · R$ 100 investidos (preço + dividendos reinvestidos)
        </h2>
        <label className="flex items-center gap-2 text-xs text-gray-400 cursor-pointer">
          <input type="checkbox" checked={escalaLog} onChange={(e) => setEscalaLog(e.target.checked)} className="accent-green-500" />
          Escala logarítmica (mesma distância = mesma % de alta)
        </label>
      </div>
      <ResponsiveContainer width="100%" height={320}>
        <LineChart data={linhas} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#262626" vertical={false} />
          <XAxis dataKey="ano" tick={{ fill: "#9ca3af", fontSize: 11 }} stroke="#404040" />
          <YAxis
            scale={escalaLog ? "log" : "auto"}
            domain={escalaLog ? ["auto", "auto"] : [0, "auto"]}
            allowDataOverflow
            tick={{ fill: "#9ca3af", fontSize: 11 }}
            stroke="#404040"
            tickFormatter={(v: number) => formatNumber(v, 0)}
          />
          <ReferenceLine y={100} stroke="#737373" strokeDasharray="3 3" />
          <Tooltip
            contentStyle={{ background: "#111827", border: "1px solid #374151", fontSize: 12 }}
            labelStyle={{ color: "#e5e7eb" }}
            itemSorter={(item) => -(Number(item.value) || 0)}
            formatter={(v: number, nome: string) => [formatBRL(v), nome]}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {tickers.map((t, i) => (
            <Line key={t} type="linear" dataKey={t} stroke={CORES[i % CORES.length]} strokeWidth={1.5} dot={false} connectNulls={false} />
          ))}
          <Line type="linear" dataKey="Carteira" stroke="#ffffff" strokeWidth={3} dot={false} />
        </LineChart>
      </ResponsiveContainer>

      <div>
        <p className="text-xs text-gray-500 mb-2">
          Retorno total de cada ano (valorização + dividendos). Passe o mouse para ver a divisão.
          {temSemProventos &&
            " Cinza: anos antes do primeiro provento registrado no Yahoo (que só tem proventos da B3 a partir de 2005–2010); esses anos ficam fora das contas para não subestimar o retorno."}
        </p>
        <div className="overflow-x-auto">
          <table className="text-xs border-separate border-spacing-0.5">
            <thead>
              <tr>
                <th className="px-2 py-1 text-left text-gray-500 font-medium sticky left-0 bg-gray-900">Ação</th>
                {anos.map((ano) => (
                  <th key={ano} className="px-1 py-1 text-gray-500 font-medium">{String(ano).slice(2)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.acoes.map((a) => {
                const porAno = new Map(a.historico.map((h) => [h.ano, h]));
                return (
                  <tr key={a.ticker}>
                    <td className="px-2 py-1 font-bold text-green-400 sticky left-0 bg-gray-900">{a.ticker}</td>
                    {anos.map((ano) => {
                      const h = porAno.get(ano);
                      if (!h) return <td key={ano} className="px-1 py-1 text-center text-gray-700">·</td>;
                      return (
                        <td
                          key={ano}
                          title={`${a.ticker} ${ano}: valorização ${formatPercent(h.valorizacao)} + dividendos ${formatPercent(h.dividendos)}${h.sem_proventos ? " (sem dado de proventos)" : ""}`}
                          className={`px-1 py-1 text-center rounded min-w-[40px] ${h.sem_proventos ? "text-gray-500 italic" : "text-white"}`}
                          style={{ background: h.sem_proventos ? "#1f2937" : corRetorno(h.total) }}
                        >
                          {formatNumber(h.total, 0)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              <tr>
                <td className="px-2 py-1 font-bold text-white sticky left-0 bg-gray-900">Carteira</td>
                {anos.map((ano) => {
                  const h = data.historico.find((x) => x.ano === ano);
                  if (!h) return <td key={ano} className="px-1 py-1 text-center text-gray-700">·</td>;
                  return (
                    <td
                      key={ano}
                      title={`Carteira ${ano}: valorização ${formatPercent(h.valorizacao)} + dividendos ${formatPercent(h.dividendos)}`}
                      className="px-1 py-1 text-center rounded font-semibold text-white"
                      style={{ background: corRetorno(h.total) }}
                    >
                      {formatNumber(h.total, 0)}
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Projecao({
  data,
  horizonte,
  setHorizonte,
}: {
  data: CarteiraResponse;
  horizonte: number;
  setHorizonte: (h: number) => void;
}) {
  const [real, setReal] = useState(true);
  const { inflacao, setInflacao } = useContext(InflacaoContext);
  if (data.projecao.length === 0) return null;
  const valor = data.valor ?? VALOR_EXEMPLO;
  const pontos = data.projecao.map((p) => ({
    ano: p.ano,
    faixa: (real ? [p.pessimista_real * valor, p.otimista_real * valor] : [p.pessimista * valor, p.otimista * valor]) as [
      number,
      number,
    ],
    base: (real ? p.base_real : p.base) * valor,
    investido: valor,
  }));
  // O otimista cresce muito mais rápido que o base; corta o eixo para o cenário base não ficar achatado
  const ultimo = pontos[pontos.length - 1];
  const topo = Math.min(ultimo.faixa[1], ultimo.base * 2.5);
  const marcos = data.projecao.filter((p) => p.ano > 0 && (p.ano === 1 || p.ano % 5 === 0 || p.ano === horizonte));
  const anoAtual = new Date().getFullYear();
  // IPCA esperado por ano, agrupando os anos seguidos com o mesmo valor
  const faixasInflacao: { de: number; ate: number; ipca: number }[] = [];
  for (const p of data.projecao) {
    if (p.inflacao === null) continue;
    const ano = anoAtual + p.ano;
    const ultimaFaixa = faixasInflacao[faixasInflacao.length - 1];
    if (ultimaFaixa && ultimaFaixa.ipca === p.inflacao) ultimaFaixa.ate = ano;
    else faixasInflacao.push({ de: ano, ate: ano, ipca: p.inflacao });
  }
  const th = "px-3 py-1.5 text-left text-xs font-medium text-gray-500 whitespace-nowrap";
  const td = "px-3 py-1.5 text-sm text-gray-300 whitespace-nowrap";
  const v = (nominal: number, deflacionado: number) => formatBRL((real ? deflacionado : nominal) * valor);

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3">
      <div className="flex items-baseline justify-between flex-wrap gap-2">
        <h2 className="text-sm font-semibold text-white">
          Projeção se a carteira repetir o histórico de {data.ano_inicio}–{data.ano_fim}
          {data.valor === null && (
            <span className="text-gray-500 font-normal"> · exemplo com {formatBRL(VALOR_EXEMPLO)}</span>
          )}
        </h2>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex rounded border border-gray-700 overflow-hidden">
            {(
              [
                [true, "Em reais de hoje"],
                [false, "Nominal"],
              ] as [boolean, string][]
            ).map(([id, nome]) => (
              <button
                key={nome}
                onClick={() => setReal(id)}
                aria-pressed={real === id}
                className={`text-xs px-2.5 py-1 transition-colors ${
                  real === id ? "bg-green-700 text-white" : "text-gray-400 hover:text-white"
                }`}
              >
                {nome}
              </button>
            ))}
          </div>
          <span className="text-xs text-gray-400 ml-2">Horizonte</span>
          {HORIZONTES.map((h) => (
            <button
              key={h}
              onClick={() => setHorizonte(h)}
              aria-pressed={horizonte === h}
              className={`text-xs px-2.5 py-1 rounded border transition-colors ${
                horizonte === h ? "bg-green-700 border-green-600 text-white" : "border-gray-700 text-gray-400 hover:text-white"
              }`}
            >
              {h} anos
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="bg-gray-950/60 rounded-lg p-3">
          <p className="text-xs text-gray-500">Rendimento nominal esperado</p>
          <p className="text-lg font-bold" style={{ color: pctColor(data.retorno_esperado) }}>
            {formatPercent(data.retorno_esperado)} a.a.
          </p>
        </div>
        <div className="bg-gray-950/60 rounded-lg p-3">
          <p className="text-xs text-gray-500">Inflação esperada (média no horizonte)</p>
          <p className="text-lg font-bold text-gray-200">{formatPercent(data.inflacao_esperada_anual)} a.a.</p>
        </div>
        <div className="bg-gray-950/60 rounded-lg p-3 border border-green-900">
          <p className="text-xs text-gray-500">Rendimento real esperado</p>
          <p className="text-lg font-bold" style={{ color: pctColor(data.retorno_real_futuro) }}>
            {formatPercent(data.retorno_real_futuro)} a.a.
          </p>
          <p className="text-[11px] text-gray-600">(1 + nominal) ÷ (1 + inflação) − 1</p>
        </div>
      </div>

      <div className="flex items-end gap-3 flex-wrap text-xs text-gray-400">
        <div>
          <p>
            IPCA esperado: <span className="text-gray-500">{data.fonte_inflacao_esperada ?? "—"}</span>
          </p>
          <div className="flex flex-wrap gap-1.5 mt-1">
            {faixasInflacao.map((f) => (
              <span key={f.de} className="bg-gray-800 rounded px-2 py-0.5 text-gray-300">
                <span className="text-gray-500">{f.de === f.ate ? f.de : `${f.de}–${f.ate}`}</span> {formatPercent(f.ipca)}
              </span>
            ))}
          </div>
        </div>
        <div className="w-44 ml-auto">
          <NumberInput
            label="Testar outra inflação (% a.a.)"
            value={inflacao}
            onChange={setInflacao}
            step="0.5"
            placeholder="Focus"
          />
        </div>
      </div>

      <ResponsiveContainer width="100%" height={280}>
        <ComposedChart data={pontos} margin={{ top: 8, right: 8, left: 16, bottom: 0 }}>
          <CartesianGrid stroke="#262626" vertical={false} />
          <XAxis dataKey="ano" tick={{ fill: "#9ca3af", fontSize: 11 }} stroke="#404040" tickFormatter={(a: number) => `+${a}a`} />
          <YAxis
            domain={[0, topo]}
            allowDataOverflow
            tick={{ fill: "#9ca3af", fontSize: 11 }}
            stroke="#404040"
            tickFormatter={(x: number) => (x >= 1e6 ? `${formatNumber(x / 1e6, 1)} mi` : `${formatNumber(x / 1e3, 0)} mil`)}
          />
          <Tooltip
            contentStyle={{ background: "#111827", border: "1px solid #374151", fontSize: 12 }}
            labelStyle={{ color: "#e5e7eb" }}
            labelFormatter={(a: number) => `Daqui a ${a} ${a === 1 ? "ano" : "anos"} (${anoAtual + a})`}
            formatter={(x: number | [number, number], nome: string) =>
              Array.isArray(x) ? [`${formatBRL(x[0])} a ${formatBRL(x[1])}`, nome] : [formatBRL(x), nome]
            }
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Area dataKey="faixa" name="Faixa (pessimista a otimista)" stroke="none" fill="#22c55e" fillOpacity={0.15} />
          <Line dataKey="base" name={real ? "Cenário base, em reais de hoje" : "Cenário base"} stroke="#22c55e" strokeWidth={2.5} dot={false} />
          <Line dataKey="investido" name="Valor investido" stroke="#9ca3af" strokeDasharray="5 4" strokeWidth={1.5} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
      <div className="overflow-x-auto">
        <table className="text-gray-300">
          <thead>
            <tr>
              <th className={th}>Daqui a</th>
              <th className={th}>Pessimista</th>
              <th className={th}>Base</th>
              <th className={th}>Otimista</th>
              <th className={th}>Ganho real (base)</th>
              <th className={th}>Dividendos no ano</th>
              <th className={th}>Por mês</th>
            </tr>
          </thead>
          <tbody>
            {marcos.map((p) => {
              const div = real ? p.dividendos_real : p.dividendos;
              return (
                <tr key={p.ano}>
                  <td className={`${td} text-gray-400`}>
                    {p.ano} {p.ano === 1 ? "ano" : "anos"} <span className="text-gray-600">({anoAtual + p.ano})</span>
                  </td>
                  <td className={td}>{v(p.pessimista, p.pessimista_real)}</td>
                  <td className={`${td} font-semibold text-green-400`}>{v(p.base, p.base_real)}</td>
                  <td className={td}>{v(p.otimista, p.otimista_real)}</td>
                  <td className={td} style={{ color: pctColor(p.base_real - 1) }}>
                    {formatBRL((p.base_real - 1) * valor)}
                  </td>
                  <td className={td}>{div !== null ? formatBRL(div * valor) : "—"}</td>
                  <td className={td}>{div !== null ? formatBRL((div * valor) / 12) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-600">
        Base: cresce {formatPercent(data.retorno_esperado)} ao ano, com os dividendos reinvestidos. A faixa vem da
        oscilação de cada ano no histórico e se abre com o tempo: há 10% de chance de ficar abaixo do pessimista e
        10% de passar do otimista, se o futuro se parecer com o passado (o gráfico corta o topo da faixa; os valores
        estão na tabela). Dividendos do ano = patrimônio no início do ano × DY esperado (
        {formatPercent(data.dy_esperado)}). <strong className="text-gray-500">Em reais de hoje</strong> = valor ÷
        inflação esperada acumulada até o ano (Focus do Banco Central: mediana do mercado para o IPCA de cada ano;
        depois do último ano do Focus, repete o último). Ganho real = quanto o poder de compra cresceu acima do valor
        investido. Não é promessa: o passado da bolsa não garante o futuro.
      </p>
    </div>
  );
}

function MonteCarloSecao({ data }: { data: CarteiraResponse }) {
  const { semente, setSemente } = useContext(InflacaoContext);
  const [verCaminhos, setVerCaminhos] = useState(true);
  const mc = data.monte_carlo;
  const valor = data.valor ?? VALOR_EXEMPLO;
  const pontos = useMemo(() => {
    if (!mc) return [];
    return mc.percentis_real.map((p) => {
      const ponto: Record<string, number | [number, number]> = {
        ano: p.ano,
        faixa90: [p.p5 * valor, p.p95 * valor],
        faixa50: [p.p25 * valor, p.p75 * valor],
        mediana: p.p50 * valor,
      };
      mc.caminhos_real.forEach((c, i) => {
        ponto[`c${i}`] = c[p.ano] * valor;
      });
      return ponto;
    });
  }, [mc, valor]);
  if (!mc) return null;

  const anoAtual = new Date().getFullYear();
  const ultimo = mc.percentis_real[mc.percentis_real.length - 1];
  const horizonte = ultimo.ano;
  const marcos = mc.percentis_real.filter((p) => p.ano > 0 && (p.ano === 1 || p.ano % 5 === 0 || p.ano === horizonte));
  const topo = ultimo.p95 * valor * 1.05;
  const histograma = mc.histograma_real.map((h, i) => ({
    faixa:
      i === mc.histograma_real.length - 1
        ? `${formatBRL(h.de * valor)} ou mais`
        : `${formatBRL(h.de * valor)} a ${formatBRL(h.ate * valor)}`,
    meio: ((h.de + h.ate) / 2) * valor,
    pct: (h.simulacoes / mc.simulacoes) * 100,
    perda: h.ate <= 1,
  }));
  const th = "px-2 py-1.5 text-left text-xs font-medium text-gray-500 whitespace-nowrap";
  const td = "px-2 py-1.5 text-xs text-gray-300 whitespace-nowrap";
  const abrev = (x: number) => (x >= 1e6 ? `${formatNumber(x / 1e6, 1)} mi` : `${formatNumber(x / 1e3, 0)} mil`);

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-4">
      <div className="flex items-start justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Simulações de Monte Carlo · {formatNumber(mc.simulacoes, 0)} futuros possíveis em {horizonte} anos
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Cada simulação junta trechos de anos reais seguidos da carteira ({mc.anos_historicos} anos, {data.ano_inicio}–
            {data.ano_fim}; trechos de {mc.bloco_medio} anos em média), com retorno e dividendos de cada ano, e
            sorteia também quanto a média do futuro pode ser diferente da média desses anos. Valores em reais de
            hoje (IPCA esperado).
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-gray-400 cursor-pointer">
            <input type="checkbox" checked={verCaminhos} onChange={(e) => setVerCaminhos(e.target.checked)} className="accent-green-500" />
            Mostrar caminhos sorteados
          </label>
          <button
            onClick={() => setSemente(semente + 1)}
            className="flex items-center gap-1.5 text-xs border border-gray-700 rounded px-2.5 py-1 text-gray-300 hover:text-white hover:border-gray-500"
          >
            <RefreshCw className="w-3 h-3" /> Sortear de novo
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-gray-950/60 rounded-lg p-3">
          <p className="text-xs text-gray-500">Perder poder de compra</p>
          <p className="text-lg font-bold" style={{ color: semaforo(mc.prob_perda_real, 5, 20, false) }}>
            {formatPercent(mc.prob_perda_real, 1)}
          </p>
          <p className="text-[11px] text-gray-600">terminar abaixo do investido, em reais de hoje</p>
        </div>
        <div className="bg-gray-950/60 rounded-lg p-3">
          <p className="text-xs text-gray-500">Perder dinheiro (nominal)</p>
          <p className="text-lg font-bold" style={{ color: semaforo(mc.prob_perda_nominal, 5, 20, false) }}>
            {formatPercent(mc.prob_perda_nominal, 1)}
          </p>
          <p className="text-[11px] text-gray-600">terminar com menos reais do que pôs</p>
        </div>
        <div className="bg-gray-950/60 rounded-lg p-3">
          <p className="text-xs text-gray-500">Dobrar o poder de compra</p>
          <p className="text-lg font-bold text-green-400">{formatPercent(mc.prob_dobrar_real, 1)}</p>
          <p className="text-[11px] text-gray-600">2× o investido, em reais de hoje</p>
        </div>
        <div className="bg-gray-950/60 rounded-lg p-3">
          <p className="text-xs text-gray-500">Passar por queda ≥ 30%</p>
          <p className="text-lg font-bold" style={{ color: semaforo(mc.prob_queda_30, 10, 30, false) }}>
            {formatPercent(mc.prob_queda_30, 1)}
          </p>
          <p className="text-[11px] text-gray-600">
            do pico ao fundo · queda típica {formatPercent(mc.queda_maxima_mediana, 0)}, 5% piores{" "}
            {formatPercent(mc.queda_maxima_p5, 0)}
          </p>
        </div>
        <div className="bg-gray-950/60 rounded-lg p-3">
          <p className="text-xs text-gray-500">Dividendos no ano {horizonte} (por mês)</p>
          <p className="text-lg font-bold text-gray-100">{formatBRL((mc.renda_final_real.p50 * valor) / 12)}</p>
          <p className="text-[11px] text-gray-600">
            80% entre {formatBRL((mc.renda_final_real.p10 * valor) / 12)} e{" "}
            {formatBRL((mc.renda_final_real.p90 * valor) / 12)}
          </p>
        </div>
      </div>

      <ResponsiveContainer width="100%" height={320}>
        <ComposedChart data={pontos} margin={{ top: 8, right: 8, left: 16, bottom: 0 }}>
          <CartesianGrid stroke="#262626" vertical={false} />
          <XAxis dataKey="ano" tick={{ fill: "#9ca3af", fontSize: 11 }} stroke="#404040" tickFormatter={(a: number) => `+${a}a`} />
          <YAxis domain={[0, topo]} allowDataOverflow tick={{ fill: "#9ca3af", fontSize: 11 }} stroke="#404040" tickFormatter={abrev} />
          <ReferenceLine y={valor} stroke="#9ca3af" strokeDasharray="5 4" />
          <Tooltip
            contentStyle={{ background: "#111827", border: "1px solid #374151", fontSize: 12 }}
            labelStyle={{ color: "#e5e7eb" }}
            labelFormatter={(a: number) => `Daqui a ${a} ${a === 1 ? "ano" : "anos"} (${anoAtual + a})`}
            formatter={(x: number | [number, number], nome: string) =>
              Array.isArray(x) ? [`${formatBRL(x[0])} a ${formatBRL(x[1])}`, nome] : [formatBRL(x), nome]
            }
          />
          <Legend wrapperStyle={{ fontSize: 12 }} payload={[
            { value: "90% das simulações", type: "square", color: "#22c55e33" },
            { value: "50% das simulações", type: "square", color: "#22c55e77" },
            { value: "Mediana", type: "line", color: "#22c55e" },
            { value: "Valor investido", type: "line", color: "#9ca3af" },
          ]} />
          <Area dataKey="faixa90" name="90% das simulações" stroke="none" fill="#22c55e" fillOpacity={0.12} isAnimationActive={false} />
          <Area dataKey="faixa50" name="50% das simulações" stroke="none" fill="#22c55e" fillOpacity={0.25} isAnimationActive={false} />
          {verCaminhos &&
            mc.caminhos_real.map((_, i) => (
              <Line
                key={i}
                dataKey={`c${i}`}
                stroke={i < mc.caminhos_real.length / 4 ? "#f87171" : "#93c5fd"}
                strokeOpacity={0.35}
                strokeWidth={1}
                dot={false}
                isAnimationActive={false}
                legendType="none"
                tooltipType="none"
                activeDot={false}
              />
            ))}
          <Line dataKey="mediana" name="Mediana" stroke="#22c55e" strokeWidth={3} dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
      {verCaminhos && (
        <p className="text-xs text-gray-600 -mt-2">
          Linhas finas: {mc.caminhos_real.length} futuros sorteados, do pior ao melhor (em vermelho, os 25% piores).
          O gráfico corta o topo; os valores estão na tabela.
        </p>
      )}

      {mc.teste_passado && <TestePassadoBox t={mc.teste_passado} />}

      <div className="grid grid-cols-1 2xl:grid-cols-5 gap-4">
        <div className="2xl:col-span-2">
          <p className="text-xs text-gray-400 mb-1">Como terminaram as {formatNumber(mc.simulacoes, 0)} simulações (daqui a {horizonte} anos)</p>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={histograma} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid stroke="#262626" vertical={false} />
              <XAxis dataKey="meio" tick={{ fill: "#9ca3af", fontSize: 10 }} stroke="#404040" tickFormatter={abrev} minTickGap={30} />
              <YAxis unit="%" tick={{ fill: "#9ca3af", fontSize: 10 }} stroke="#404040" />
              <Tooltip
                contentStyle={{ background: "#111827", border: "1px solid #374151", fontSize: 12 }}
                labelFormatter={(_, p) => (p && p[0] ? String((p[0].payload as { faixa: string }).faixa) : "")}
                formatter={(x: number) => [formatPercent(x, 1), "Das simulações"]}
              />
              <Bar dataKey="pct" isAnimationActive={false}>
                {histograma.map((h, i) => (
                  <Cell key={i} fill={h.perda ? "#ef4444" : "#22c55e"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <p className="text-[11px] text-gray-600">
            Vermelho: terminou abaixo do valor investido em reais de hoje. A última barra junta as 5% melhores.
          </p>
        </div>
        <div className="overflow-x-auto 2xl:col-span-3">
          <table className="text-gray-300">
            <thead>
              <tr>
                <th className={th}>Daqui a</th>
                <th className={th}>5% piores</th>
                <th className={th}>25%</th>
                <th className={th}>Mediana</th>
                <th className={th}>75%</th>
                <th className={th}>5% melhores</th>
              </tr>
            </thead>
            <tbody>
              {marcos.map((p) => (
                <tr key={p.ano}>
                  <td className={`${td} text-gray-400`}>
                    {p.ano} {p.ano === 1 ? "ano" : "anos"}
                  </td>
                  <td className={td} style={{ color: p.p5 < 1 ? "#f87171" : undefined }}>{formatBRL(p.p5 * valor)}</td>
                  <td className={td}>{formatBRL(p.p25 * valor)}</td>
                  <td className={`${td} font-semibold text-green-400`}>{formatBRL(p.p50 * valor)}</td>
                  <td className={td}>{formatBRL(p.p75 * valor)}</td>
                  <td className={td}>{formatBRL(p.p95 * valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-gray-600 mt-2">
            Em reais de hoje. "5% piores" = 95% das simulações terminaram acima desse valor.
          </p>
        </div>
      </div>

      <p className="text-xs text-gray-600">
        O sorteio só conhece os anos que já aconteceram: com poucos anos (ex.: 10A) e nenhuma crise forte no período,
        o resultado fica otimista. Use o período <strong className="text-gray-500">Máximo</strong> para incluir 2008 e
        outras crises. Diferente da projeção acima (uma curva suave), aqui aparecem sequências de anos ruins seguidos.
      </p>
    </div>
  );
}

function Resultado({
  data,
  onEditar,
  horizonte,
  setHorizonte,
  valores,
}: {
  data: CarteiraResponse;
  onEditar?: () => void;
  valores?: Map<string, number>;
  horizonte: number;
  setHorizonte: (h: number) => void;
}) {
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
                Real, com a inflação esperada de {formatPercent(data.inflacao_esperada_anual)}:{" "}
                <span className="font-semibold" style={{ color: pctColor(data.retorno_real_futuro) }}>
                  {formatPercent(data.retorno_real_futuro)} a.a.
                </span>
              </p>
              <p>
                No passado, acima do IPCA: <span style={{ color: pctColor(data.retorno_real_esperado) }}>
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

      <ComportamentoAcoes data={data} />

      <Projecao data={data} horizonte={horizonte} setHorizonte={setHorizonte} />

      <MonteCarloSecao data={data} />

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
                {data.valor !== null && <th className={th}>Valor</th>}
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
                  {data.valor !== null && (
                    <td className={td}>{formatBRL(valores?.get(a.ticker) ?? (data.valor * a.peso) / 100)}</td>
                  )}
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
  horizonte,
  setHorizonte,
}: {
  itens: ItemValor[];
  setItens: (f: (prev: ItemValor[]) => ItemValor[]) => void;
  anos: number;
  horizonte: number;
  setHorizonte: (h: number) => void;
}) {
  const [novo, setNovo] = useState("");
  const { data: todas } = useScreener({});
  // O peso de cada ação é o valor investido nela; o total é o valor da carteira
  const total = itens.reduce((s, i) => s + (i.valor ?? 0), 0);
  const pesos = useMemo<CarteiraItem[]>(() => itens.map((i) => ({ ticker: i.ticker, peso: i.valor ?? 0 })), [itens]);
  const { inflacao, semente } = useContext(InflacaoContext);
  const { data, isFetching, error } = useAnalisarCarteira(
    pesos,
    anos,
    total > 0 ? total : null,
    horizonte,
    inflacao,
    semente,
  );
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
      return [...prev, ...tickers.filter((t) => !existentes.has(t)).map((t) => ({ ticker: t, valor: VALOR_POR_ACAO }))];
    });
    setNovo("");
  }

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
              <span className="w-28 text-right">Valor (R$)</span>
              <span className="w-7" />
            </div>
            {itens.map((item) => (
              <div key={item.ticker} className="flex items-center gap-2">
                <span className="flex-1 text-sm font-bold text-green-400">{item.ticker}</span>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  value={item.valor ?? ""}
                  placeholder="0"
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    setItens((prev) =>
                      prev.map((i) => (i.ticker === item.ticker ? { ...i, valor: Number.isNaN(v) ? null : v } : i)),
                    );
                  }}
                  className="w-28 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-sm text-white text-right focus:outline-none focus:border-green-500"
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
            <div className="flex justify-between border-t border-gray-800 pt-2 text-sm">
              <span className="text-gray-400">Total investido</span>
              <span className="font-semibold text-white">{formatBRL(total)}</span>
            </div>
            <p className="text-xs text-gray-600">
              Cada ação entra com {formatBRL(VALOR_POR_ACAO)}; troque pelo valor que você tem nela. O peso de cada uma
              é o valor dela sobre o total. Com tudo zerado, as ações ficam com pesos iguais.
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
        {itens.length > 0 && data && (
          <Resultado
            data={data}
            horizonte={horizonte}
            setHorizonte={setHorizonte}
            valores={new Map(itens.map((i) => [i.ticker, i.valor ?? 0]))}
          />
        )}
      </div>
    </div>
  );
}

function carregarAporte(): { valor: number; corrigir: boolean } {
  try {
    const salvo = localStorage.getItem(STORAGE_APORTE);
    if (salvo) return JSON.parse(salvo) as { valor: number; corrigir: boolean };
  } catch {
    // ignora cache corrompido
  }
  return { valor: 5000, corrigir: true };
}

function AportesMensais({
  itens,
  setItens,
  anos,
  horizonte,
  setHorizonte,
  irParaEscolher,
}: {
  itens: ItemValor[];
  setItens: (f: (prev: ItemValor[]) => ItemValor[]) => void;
  anos: number;
  horizonte: number;
  setHorizonte: (h: number) => void;
  irParaEscolher: () => void;
}) {
  const [aporte, setAporte] = useState(carregarAporte);
  const [real, setReal] = useState(true);
  const { inflacao, semente, setSemente } = useContext(InflacaoContext);
  useEffect(() => {
    localStorage.setItem(STORAGE_APORTE, JSON.stringify(aporte));
  }, [aporte]);

  const req = useMemo(
    () => ({
      itens: itens.map((i) => ({ ticker: i.ticker, valor: i.valor ?? 0, pct_aporte: i.pctAporte ?? null })),
      aporte_mensal: aporte.valor,
      corrigir_aporte: aporte.corrigir,
      anos,
      horizonte,
      inflacao,
      semente,
    }),
    [itens, aporte, anos, horizonte, inflacao, semente],
  );
  const { data, isFetching, error } = useAportes(req);
  const otimizar = useOtimizarAportes();
  const sugestao = otimizar.data;
  const aplicarMelhor = () =>
    otimizar.mutate(req, {
      onSuccess: (r) => {
        const pcts = new Map(r.distribuicao.map((d) => [d.ticker, d.pct_sugerido]));
        setItens((prev) => prev.map((i) => (pcts.has(i.ticker) ? { ...i, pctAporte: pcts.get(i.ticker) ?? 0 } : i)));
      },
    });
  const somaPct = itens.reduce((s, i) => s + (i.pctAporte ?? 0), 0);
  const pctEfetivo = new Map((data?.acoes ?? []).map((a) => [a.ticker, a.pct_aporte]));

  if (itens.length === 0) {
    return (
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-8 text-center text-gray-500">
        Escolha as ações primeiro em{" "}
        <button onClick={irParaEscolher} className="text-green-400 hover:text-green-300">
          Escolher ações
        </button>{" "}
        (ou monte uma carteira e clique em "Ajustar estas ações"). Os aportes usam as mesmas ações.
      </div>
    );
  }

  const ultimo = data?.base[data.base.length - 1];
  const marcos = (data?.base ?? []).filter((p) => p.ano > 0 && (p.ano === 1 || p.ano % 5 === 0 || p.ano === horizonte));
  const pontos = (data?.base ?? []).map((p, i) => {
    const mc = data?.percentis_real[i];
    return {
      ano: p.ano,
      aportado: real ? p.aportado_real : p.aportado,
      patrimonio: real ? p.patrimonio_real : p.patrimonio,
      faixa90: mc && real ? ([mc.p5, mc.p95] as [number, number]) : undefined,
      faixa50: mc && real ? ([mc.p25, mc.p75] as [number, number]) : undefined,
      mediana: mc && real ? mc.p50 : undefined,
    };
  });
  const topo = data && data.percentis_real.length > 0 && real
    ? Math.max(data.percentis_real[data.percentis_real.length - 1].p75 * 1.3, ultimo?.patrimonio_real ?? 0)
    : (ultimo?.patrimonio ?? 0) * 1.1;
  const anoAtual = new Date().getFullYear();
  const th = "px-2 py-1.5 text-left text-xs font-medium text-gray-500 whitespace-nowrap";
  const td = "px-2 py-1.5 text-xs text-gray-300 whitespace-nowrap";
  const abrev = (x: number) => (x >= 1e6 ? `${formatNumber(x / 1e6, 1)} mi` : `${formatNumber(x / 1e3, 0)} mil`);

  return (
    <div className="flex gap-6 items-start flex-col lg:flex-row">
      <aside className="w-full lg:w-80 shrink-0 bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white">Aporte mensal</h2>
        <NumberInput
          label="Valor do aporte por mês (R$)"
          value={aporte.valor}
          onChange={(v) => setAporte((a) => ({ ...a, valor: v !== null && v > 0 ? v : 0 }))}
          step="500"
          placeholder="5000"
        />
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={aporte.corrigir}
            onChange={(e) => setAporte((a) => ({ ...a, corrigir: e.target.checked }))}
            className="w-4 h-4 accent-green-500 mt-0.5"
          />
          <span className="text-sm text-gray-300">
            Corrigir o aporte pela inflação
            <span className="block text-xs text-gray-600">Sobe todo ano pelo IPCA esperado (mesmo poder de compra)</span>
          </span>
        </label>

        <div className="space-y-2">
          <div className="flex text-xs text-gray-500">
            <span className="flex-1">Ação</span>
            <span className="w-16 text-right">% aporte</span>
            <span className="w-24 text-right">Por mês</span>
          </div>
          {itens.map((item) => {
            const efetivo = pctEfetivo.get(item.ticker);
            return (
              <div key={item.ticker} className="flex items-center gap-2">
                <span className="flex-1 text-sm">
                  <span className="font-bold text-green-400">{item.ticker}</span>
                  <span className="block text-[11px] text-gray-600">já tem {formatBRL(item.valor ?? 0)}</span>
                </span>
                <input
                  type="number"
                  min="0"
                  step="5"
                  value={item.pctAporte ?? ""}
                  placeholder={efetivo !== undefined ? formatNumber(efetivo, 0) : "—"}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    setItens((prev) =>
                      prev.map((i) => (i.ticker === item.ticker ? { ...i, pctAporte: Number.isNaN(v) ? null : v } : i)),
                    );
                  }}
                  className="w-16 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-sm text-white text-right focus:outline-none focus:border-green-500"
                />
                <span className="w-24 text-right text-xs text-gray-400">
                  {efetivo !== undefined ? formatBRL((aporte.valor * efetivo) / 100) : "—"}
                </span>
              </div>
            );
          })}
          <div className="flex justify-between border-t border-gray-800 pt-2 text-sm">
            <span className="text-gray-400">Total</span>
            <span className={`font-semibold ${somaPct > 100 ? "text-yellow-400" : "text-white"}`}>
              {formatNumber(somaPct, 0)}% digitado
            </span>
          </div>
          <p className="text-xs text-gray-600">
            Em branco = divide igualmente o que falta para 100% (o valor cinza é o que será usado). Acima de 100%, tudo
            é reescalado. O que você já tem em cada ação vem de "Escolher ações".
          </p>
          <button
            onClick={aplicarMelhor}
            disabled={otimizar.isPending}
            className="w-full flex items-center justify-center gap-1.5 text-sm bg-green-600 hover:bg-green-500 disabled:opacity-60 text-white rounded-lg py-2 transition-colors"
          >
            {otimizar.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Melhor distribuição
          </button>
          {otimizar.error && <p className="text-xs text-red-400">{(otimizar.error as Error).message}</p>}
          {sugestao && sugestao.mediana_sugerida_real != null && sugestao.mediana_atual_real != null && (
            <div className="bg-gray-950/60 rounded-lg p-2.5 text-xs text-gray-400 space-y-1">
              <p>
                Resultado do meio dos {formatNumber(sugestao.simulacoes ?? 0, 0)} futuros, em reais de hoje:{" "}
                <span className="text-gray-300">{formatBRL(sugestao.mediana_atual_real)}</span> com a divisão anterior →{" "}
                <span className="text-green-400 font-semibold">{formatBRL(sugestao.mediana_sugerida_real)}</span>.
              </p>
              <p>
                Terminar abaixo do investido: {formatPercent(sugestao.prob_abaixo_atual ?? 0, 1)} →{" "}
                {formatPercent(sugestao.prob_abaixo_sugerida ?? 0, 1)}.
              </p>
              <p className="text-gray-600">
                Busca o % de cada ação que deixa o maior patrimônio no futuro do meio do Monte Carlo, com no máximo{" "}
                {formatNumber(sugestao.teto ?? 40, 0)}% do aporte numa ação só, para não pôr tudo numa ação. Usa o
                período, o horizonte e a inflação escolhidos; é o passado, não uma garantia.
              </p>
            </div>
          )}
          <button
            onClick={() => setItens((prev) => prev.map((i) => ({ ...i, pctAporte: null })))}
            className="w-full text-xs text-gray-500 hover:text-gray-300 transition-colors py-1"
          >
            Dividir igualmente
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 w-full space-y-4">
        {isFetching && (
          <p className="text-xs text-gray-500 flex items-center gap-1">
            <Loader2 className="w-3 h-3 animate-spin" /> Simulando...
          </p>
        )}
        {error && <p className="text-sm text-red-400">{(error as Error).message}</p>}
        {data && data.nao_encontrados.length > 0 && (
          <div className="bg-yellow-950 border border-yellow-800 rounded-lg p-3 text-sm text-yellow-300">
            Fora do cache do screener: {data.nao_encontrados.join(", ")}.
          </div>
        )}
        {data && ultimo && (
          <>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-sm font-semibold text-white">
                {formatBRL(aporte.valor)} por mês durante {horizonte} anos
                <span className="text-gray-500 font-normal"> · histórico de {data.anos_historicos} anos</span>
              </h2>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex rounded border border-gray-700 overflow-hidden">
                  {(
                    [
                      [true, "Em reais de hoje"],
                      [false, "Nominal"],
                    ] as [boolean, string][]
                  ).map(([id, nome]) => (
                    <button
                      key={nome}
                      onClick={() => setReal(id)}
                      aria-pressed={real === id}
                      className={`text-xs px-2.5 py-1 transition-colors ${real === id ? "bg-green-700 text-white" : "text-gray-400 hover:text-white"}`}
                    >
                      {nome}
                    </button>
                  ))}
                </div>
                {HORIZONTES.map((h) => (
                  <button
                    key={h}
                    onClick={() => setHorizonte(h)}
                    aria-pressed={horizonte === h}
                    className={`text-xs px-2.5 py-1 rounded border transition-colors ${
                      horizonte === h ? "bg-green-700 border-green-600 text-white" : "border-gray-700 text-gray-400 hover:text-white"
                    }`}
                  >
                    {h} anos
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Kpi
                titulo="Total investido"
                valor={formatBRL(real ? ultimo.aportado_real : ultimo.aportado)}
                detalhe={
                  <p>
                    O que você já tem + aportes{aporte.corrigir && ` (último aporte: ${formatBRL(ultimo.aporte_mensal)}/mês)`}
                  </p>
                }
              />
              <Kpi
                titulo={`Patrimônio em ${anoAtual + horizonte} (base)`}
                valor={formatBRL(real ? ultimo.patrimonio_real : ultimo.patrimonio)}
                cor="#4ade80"
                detalhe={
                  <p>
                    Ganho de {formatBRL(real ? ultimo.patrimonio_real - ultimo.aportado_real : ultimo.patrimonio - ultimo.aportado)}{" "}
                    sobre o investido
                  </p>
                }
              />
              <Kpi
                titulo="Dividendos por mês no fim"
                valor={formatBRL(real ? ultimo.renda_mensal_real : ultimo.renda_mensal)}
                cor="#4ade80"
                detalhe={
                  data.renda_mensal_final_real && (
                    <p>
                      Monte Carlo (reais de hoje): 80% entre {formatBRL(data.renda_mensal_final_real.p10)} e{" "}
                      {formatBRL(data.renda_mensal_final_real.p90)}
                    </p>
                  )
                }
              />
              <Kpi
                titulo="Terminar abaixo do investido"
                valor={formatPercent(data.prob_abaixo_aportado_real, 1)}
                cor={semaforo(data.prob_abaixo_aportado_real, 5, 20, false)}
                detalhe={
                  <>
                    <p>em reais de hoje, em {formatNumber(data.simulacoes, 0)} simulações</p>
                    <p>Chance de dobrar o investido: {formatPercent(data.prob_dobrar_aportado_real, 1)}</p>
                  </>
                }
              />
            </div>

            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-semibold text-white">Patrimônio × investido</h3>
              <ResponsiveContainer width="100%" height={300}>
                <ComposedChart data={pontos} margin={{ top: 8, right: 8, left: 16, bottom: 0 }}>
                  <CartesianGrid stroke="#262626" vertical={false} />
                  <XAxis dataKey="ano" tick={{ fill: "#9ca3af", fontSize: 11 }} stroke="#404040" tickFormatter={(a: number) => `+${a}a`} />
                  <YAxis domain={[0, topo]} allowDataOverflow tick={{ fill: "#9ca3af", fontSize: 11 }} stroke="#404040" tickFormatter={abrev} />
                  <Tooltip
                    contentStyle={{ background: "#111827", border: "1px solid #374151", fontSize: 12 }}
                    labelStyle={{ color: "#e5e7eb" }}
                    labelFormatter={(a: number) => `Daqui a ${a} ${a === 1 ? "ano" : "anos"} (${anoAtual + a})`}
                    formatter={(x: number | [number, number], nome: string) =>
                      Array.isArray(x) ? [`${formatBRL(x[0])} a ${formatBRL(x[1])}`, nome] : [formatBRL(x), nome]
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  {real && (
                    <Area dataKey="faixa90" name="Monte Carlo: 90% dos cenários" stroke="none" fill="#22c55e" fillOpacity={0.12} isAnimationActive={false} />
                  )}
                  {real && (
                    <Area dataKey="faixa50" name="Monte Carlo: 50% dos cenários" stroke="none" fill="#22c55e" fillOpacity={0.25} isAnimationActive={false} />
                  )}
                  <Area dataKey="aportado" name="Total investido" stroke="#9ca3af" fill="#9ca3af" fillOpacity={0.15} isAnimationActive={false} />
                  <Line dataKey="patrimonio" name="Cenário base" stroke="#22c55e" strokeWidth={2.5} dot={false} isAnimationActive={false} />
                  {real && (
                    <Line dataKey="mediana" name="Mediana do Monte Carlo" stroke="#facc15" strokeDasharray="5 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
              <div className="flex items-center justify-between flex-wrap gap-2">
                <p className="text-xs text-gray-600">
                  Base: cada ação rende todo ano a sua média histórica. Monte Carlo: {formatNumber(data.simulacoes, 0)}{" "}
                  futuros com trechos de anos reais seguidos e a incerteza da média. {data.fonte_inflacao_esperada && `IPCA esperado: ${data.fonte_inflacao_esperada}.`}
                </p>
                <button
                  onClick={() => setSemente(semente + 1)}
                  className="flex items-center gap-1.5 text-xs border border-gray-700 rounded px-2.5 py-1 text-gray-300 hover:text-white hover:border-gray-500"
                >
                  <RefreshCw className="w-3 h-3" /> Sortear de novo
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 2xl:grid-cols-2 gap-4">
              <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 overflow-x-auto">
                <h3 className="text-sm font-semibold text-white mb-2">Ano a ano ({real ? "reais de hoje" : "nominal"})</h3>
                <table className="text-gray-300">
                  <thead>
                    <tr>
                      <th className={th}>Daqui a</th>
                      <th className={th}>Investido</th>
                      <th className={th}>Patrimônio (base)</th>
                      <th className={th}>Monte Carlo (5% piores – mediana – 5% melhores)</th>
                      <th className={th}>Dividendos/mês</th>
                    </tr>
                  </thead>
                  <tbody>
                    {marcos.map((p) => {
                      const mc = data.percentis_real[p.ano];
                      return (
                        <tr key={p.ano}>
                          <td className={`${td} text-gray-400`}>
                            {p.ano} {p.ano === 1 ? "ano" : "anos"} <span className="text-gray-600">({anoAtual + p.ano})</span>
                          </td>
                          <td className={td}>{formatBRL(real ? p.aportado_real : p.aportado)}</td>
                          <td className={`${td} font-semibold text-green-400`}>{formatBRL(real ? p.patrimonio_real : p.patrimonio)}</td>
                          <td className={td}>
                            {mc ? `${abrev(mc.p5)} – ${abrev(mc.p50)} – ${abrev(mc.p95)}` : "—"}
                            <span className="text-gray-600"> (reais de hoje)</span>
                          </td>
                          <td className={td}>{formatBRL(real ? p.renda_mensal_real : p.renda_mensal)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 overflow-x-auto">
                <h3 className="text-sm font-semibold text-white mb-2">
                  Como fica cada ação em {anoAtual + horizonte} (base, {real ? "reais de hoje" : "nominal"})
                </h3>
                <table className="text-gray-300">
                  <thead>
                    <tr>
                      <th className={th}>Ação</th>
                      <th className={th}>% aporte</th>
                      <th className={th}>Já tem</th>
                      <th className={th}>Vai aportar</th>
                      <th className={th}>Valor final</th>
                      <th className={th}>Peso final</th>
                      <th className={th}>Retorno usado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.composicao.map((c) => (
                      <tr key={c.ticker}>
                        <td className={`${td} font-bold text-green-400`}>{c.ticker}</td>
                        <td className={td}>{formatPercent(pctEfetivo.get(c.ticker) ?? null, 0)}</td>
                        <td className={td}>{formatBRL(c.inicial)}</td>
                        <td className={td}>{formatBRL(c.aportado)}</td>
                        <td className={`${td} font-semibold`}>{formatBRL(real ? c.final_real : c.final)}</td>
                        <td className={td}>{formatPercent(c.peso_final, 1)}</td>
                        <td className={td}>{formatPercent(c.retorno_anual)} a.a.</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-[11px] text-gray-600 mt-2">
                  Sem rebalancear: quem recebe mais aporte ou rende mais ganha peso. "Vai aportar" é nominal.
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function MontarCarteira({
  filters,
  setFilters,
  setHorizonte,
  onEditar,
}: {
  filters: MontarCarteiraFilters;
  setFilters: (f: (prev: MontarCarteiraFilters) => MontarCarteiraFilters) => void;
  setHorizonte: (h: number) => void;
  onEditar: (itens: ItemValor[]) => void;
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
            onClick={() =>
              setFilters((f) => ({ ...DEFAULT_MONTAR, estrategia: f.estrategia, anos: f.anos, valor: f.valor, horizonte: f.horizonte, inflacao: f.inflacao, semente: f.semente }))
            }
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
              horizonte={filters.horizonte}
              setHorizonte={setHorizonte}
              onEditar={() =>
                onEditar(
                  data.acoes.map((a) => ({
                    ticker: a.ticker,
                    valor: data.valor ? Math.round((data.valor * a.peso) / 100) : VALOR_POR_ACAO,
                  })),
                )
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}

export default function CarteiraRecomendada() {
  const [modo, setModo] = useState<Modo>("montar");
  const [itens, setItens] = useState<ItemValor[]>(carregarItens);
  const [anos, setAnos] = useState(10);
  const [valor, setValor] = useState<number | null>(null);
  const [horizonte, setHorizonte] = useState(10);
  const [inflacao, setInflacao] = useState<number | null>(null);
  const [semente, setSemente] = useState(0);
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
    setMontar((f) =>
      f.anos === anos && f.valor === valor && f.horizonte === horizonte && f.inflacao === inflacao && f.semente === semente
        ? f
        : { ...f, anos, valor, horizonte, inflacao, semente },
    );
  }, [anos, valor, horizonte, inflacao, semente]);
  const inflacaoCtx = useMemo(() => ({ inflacao, setInflacao, semente, setSemente }), [inflacao, semente]);

  return (
    <InflacaoContext.Provider value={inflacaoCtx}>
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
                ["aportes", "Aportes mensais"],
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
              {PERIODOS.map(([p, nome]) => (
                <button
                  key={p}
                  onClick={() => setAnos(p)}
                  aria-pressed={anos === p}
                  title={p === ANOS_MAX ? "Todo o histórico disponível de cada ação" : undefined}
                  className={`text-xs px-3 py-1.5 rounded border transition-colors ${
                    anos === p ? "bg-green-700 border-green-600 text-white" : "border-gray-700 text-gray-400 hover:text-white"
                  }`}
                >
                  {nome}
                </button>
              ))}
            </div>
          </div>

          {modo === "montar" && (
            <div className="w-48">
              <NumberInput
                label="Valor a investir (R$)"
                value={valor}
                onChange={(v) => setValor(v !== null && v > 0 ? v : null)}
                step="1000"
                placeholder="Opcional"
              />
            </div>
          )}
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
            setHorizonte={setHorizonte}
            onEditar={(novos) => {
              setItens(() => novos);
              setModo("minhas");
            }}
          />
        ) : modo === "aportes" ? (
          <AportesMensais
            itens={itens}
            setItens={setItens}
            anos={anos}
            horizonte={horizonte}
            setHorizonte={setHorizonte}
            irParaEscolher={() => setModo("minhas")}
          />
        ) : (
          <EscolherAcoes
            itens={itens}
            setItens={setItens}
            anos={anos}
            horizonte={horizonte}
            setHorizonte={setHorizonte}
          />
        )}
      </div>
    </InflacaoContext.Provider>
  );
}

function TestePassadoBox({ t }: { t: TestePassado }) {
  const pct = (x: number) => formatPercent((x / t.janelas) * 100, 0);
  const cor = (x: number) => {
    // Faixa de 90%: perto de 90% (ou acima) = honesta; bem abaixo = estreita demais
    const p = (x / t.janelas) * 100;
    return p >= 83 ? "#22c55e" : p >= 70 ? "#facc15" : "#ef4444";
  };
  return (
    <div className="bg-gray-950/60 rounded-lg p-3 text-xs text-gray-400 space-y-1">
      <p className="text-gray-300 font-medium">Teste no passado: a faixa acerta?</p>
      <p>
        Para cada um dos {t.janelas} períodos de {t.anos_janela} anos seguidos da história, simulamos usando só os
        outros anos e vimos onde caiu o resultado real. Se o modelo for honesto, a faixa entre os 5% piores e os 5%
        melhores deve conter o resultado em cerca de 90% das vezes.
      </p>
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        <span>
          Modelo atual:{" "}
          <b style={{ color: cor(t.dentro_90) }}>
            {t.dentro_90} de {t.janelas} ({pct(t.dentro_90)})
          </b>{" "}
          dentro da faixa de 90% · {t.abaixo_p5} abaixo · {t.acima_p95} acima · faixa de 50%: {pct(t.dentro_50)}
        </span>
        <span>
          Modelo antigo (anos soltos):{" "}
          <b style={{ color: cor(t.dentro_90_antigo) }}>
            {t.dentro_90_antigo} de {t.janelas} ({pct(t.dentro_90_antigo)})
          </b>{" "}
          · faixa de 50%: {pct(t.dentro_50_antigo)}
        </span>
      </div>
      <p className="text-[11px] text-gray-600">
        Os períodos se sobrepõem e são poucos, então o teste é uma indicação, não uma prova.
      </p>
    </div>
  );
}
