import { ChevronDown, ChevronRight, Info, Loader2, Network, RefreshCw } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import {
  useCorrelacao,
  useCorrelacaoStatus,
  useMatrizCorrelacao,
  useParCorrelacao,
  useRefreshCorrelacao,
  useSetores,
} from "../hooks/useCorrelacao";
import { formatNumber, formatPercent } from "../lib/formatters";
import type { CorrelacaoSetor, FrequenciaCorrelacao } from "../types";

const BASE_PADRAO = "Saneamento";

const FREQUENCIAS: { id: FrequenciaCorrelacao; label: string; periodo: string }[] = [
  { id: "diaria", label: "Diária", periodo: "dia" },
  { id: "semanal", label: "Semanal", periodo: "semana" },
  { id: "mensal", label: "Mensal", periodo: "mês" },
];

const PERIODOS: { anos: number | null; label: string }[] = [
  { anos: null, label: "Todo o histórico" },
  { anos: 10, label: "10 anos" },
  { anos: 5, label: "5 anos" },
  { anos: 3, label: "3 anos" },
  { anos: 1, label: "1 ano" },
];

// Escala divergente: azul = andam juntos, vermelho = andam ao contrário, cinza = sem relação
const NEUTRO = [56, 56, 56];
const POSITIVO = [37, 99, 235];
const NEGATIVO = [220, 38, 38];

function corCorrelacao(valor: number | null): string {
  if (valor === null) return "transparent";
  const alvo = valor >= 0 ? POSITIVO : NEGATIVO;
  const t = Math.min(Math.abs(valor), 1);
  const [r, g, b] = NEUTRO.map((n, i) => Math.round(n + (alvo[i] - n) * t));
  return `rgb(${r}, ${g}, ${b})`;
}

function descreverCorrelacao(valor: number | null): string {
  if (valor === null) return "sem dado";
  const abs = Math.abs(valor);
  const forca = abs >= 0.7 ? "forte" : abs >= 0.4 ? "moderada" : abs >= 0.2 ? "fraca" : "quase nenhuma";
  if (forca === "quase nenhuma") return "quase nenhuma relação";
  return `${forca} ${valor > 0 ? "direta" : "oposta"}`;
}

function dataBR(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

function sinal(valor: number | null, casas = 2): string {
  if (valor === null) return "—";
  return `${valor > 0 ? "+" : ""}${formatPercent(valor, casas)}`;
}

function corTexto(valor: number | null): string {
  if (valor === null || Math.abs(valor) < 0.005) return "text-gray-400";
  return valor > 0 ? "text-green-400" : "text-red-400";
}

function BarraCorrelacao({ valor }: { valor: number | null }) {
  if (valor === null) return <span className="text-gray-600">—</span>;
  const largura = Math.min(Math.abs(valor), 1) * 50;
  return (
    <div className="flex items-center gap-2">
      <div className="relative w-24 h-2 bg-gray-800 rounded-full" aria-hidden>
        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-gray-600" />
        <div
          className="absolute top-0 bottom-0 rounded-full"
          style={{
            backgroundColor: corCorrelacao(valor >= 0 ? 1 : -1),
            width: `${largura}%`,
            left: valor >= 0 ? "50%" : `${50 - largura}%`,
          }}
        />
      </div>
      <span className="tabular-nums text-gray-200 w-12 text-right">{formatNumber(valor)}</span>
    </div>
  );
}

function DetalhePar({
  base,
  alvo,
  frequencia,
  anos,
  atualizado,
}: {
  base: string;
  alvo: string;
  frequencia: FrequenciaCorrelacao;
  anos: number | null;
  atualizado: string | null;
}) {
  const { data, isLoading } = useParCorrelacao(base, alvo, frequencia, anos, atualizado);
  const periodo = FREQUENCIAS.find((f) => f.id === frequencia)?.periodo ?? "período";

  if (isLoading || !data) {
    return (
      <div className="p-4 text-sm text-gray-500 flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Carregando gráficos...
      </div>
    );
  }

  const xs = data.pontos.map((p) => p.x ?? 0);
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const reta =
    data.beta !== null && data.alfa !== null
      ? [
          { x: xMin, y: data.alfa + data.beta * xMin },
          { x: xMax, y: data.alfa + data.beta * xMax },
        ]
      : [];
  const janela =
    frequencia === "mensal" ? "3 anos" : frequencia === "semanal" ? "52 semanas" : "252 pregões";

  return (
    <div className="grid lg:grid-cols-2 gap-6 p-4 bg-gray-950/60">
      <div>
        <p className="text-sm text-gray-200 font-medium">Correlação ao longo do tempo</p>
        <p className="text-xs text-gray-500 mb-2">
          Calculada em janelas móveis de {janela}. Se a linha muda muito, a relação não é estável.
        </p>
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={data.movel} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid stroke="#262626" vertical={false} />
            <XAxis dataKey="data" tick={{ fill: "#9ca3af", fontSize: 11 }} minTickGap={40} stroke="#404040" />
            <YAxis domain={[-1, 1]} ticks={[-1, -0.5, 0, 0.5, 1]} tick={{ fill: "#9ca3af", fontSize: 11 }} stroke="#404040" />
            <ReferenceLine y={0} stroke="#737373" />
            <Tooltip
              contentStyle={{ background: "#111827", border: "1px solid #374151", fontSize: 12 }}
              labelStyle={{ color: "#e5e7eb" }}
              formatter={(v: number) => [formatNumber(v), "Correlação"]}
            />
            <Line type="monotone" dataKey="correlacao" stroke="#3b82f6" strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div>
        <p className="text-sm text-gray-200 font-medium">
          Cada ponto é um {periodo}: {base} (horizontal) × {alvo} (vertical)
        </p>
        <p className="text-xs text-gray-500 mb-2">
          A reta mostra o efeito médio: {alvo} anda {formatNumber(data.beta)}% para cada 1% de {base}.
          {data.pontos.length >= 1500 && ` Mostrando os últimos ${data.pontos.length} ${periodo === "mês" ? "meses" : periodo + "s"}.`}
        </p>
        <ResponsiveContainer width="100%" height={220}>
          <ScatterChart margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid stroke="#262626" />
            <XAxis type="number" dataKey="x" name={base} unit="%" tick={{ fill: "#9ca3af", fontSize: 11 }} stroke="#404040" />
            <YAxis type="number" dataKey="y" name={alvo} unit="%" tick={{ fill: "#9ca3af", fontSize: 11 }} stroke="#404040" />
            <ZAxis range={[14, 14]} />
            <ReferenceLine x={0} stroke="#737373" />
            <ReferenceLine y={0} stroke="#737373" />
            <Tooltip
              cursor={{ strokeDasharray: "3 3" }}
              contentStyle={{ background: "#111827", border: "1px solid #374151", fontSize: 12 }}
              formatter={(v: number, nome: string) => [sinal(v), nome]}
            />
            <Scatter data={data.pontos} fill="#3b82f6" fillOpacity={0.45} isAnimationActive={false} />
            <Scatter data={reta} line={{ stroke: "#f59e0b", strokeWidth: 2 }} shape={() => <g />} legendType="none" isAnimationActive={false} />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export default function CorrelacaoSetores() {
  const [base, setBase] = useState<string>(BASE_PADRAO);
  const [frequencia, setFrequencia] = useState<FrequenciaCorrelacao>("semanal");
  const [anos, setAnos] = useState<number | null>(null);
  const [movimento, setMovimento] = useState<number>(1);
  const [aberto, setAberto] = useState<string | null>(null);
  const [ordem, setOrdem] = useState<"correlacao" | "sem_mercado">("correlacao");

  const { data: status } = useCorrelacaoStatus();
  const refresh = useRefreshCorrelacao();
  const atualizado = status && status.cached_count > 0 && !status.running ? status.last_updated : null;

  const { data: setores = [] } = useSetores(atualizado);
  const { data: correlacao, isLoading, error } = useCorrelacao(base, frequencia, anos, atualizado);
  const { data: matriz } = useMatrizCorrelacao(frequencia, anos, atualizado);

  const setoresComDado = useMemo(() => setores.filter((s) => s.tickers.length > 0), [setores]);
  useEffect(() => {
    if (setoresComDado.length > 0 && !setoresComDado.some((s) => s.setor === base)) {
      setBase(setoresComDado[0].setor);
    }
  }, [setoresComDado, base]);

  const periodo = FREQUENCIAS.find((f) => f.id === frequencia)?.periodo ?? "período";
  const primeiro = correlacao?.resultados.find((r) => r.setor !== "Ibovespa");
  const resultados: CorrelacaoSetor[] = useMemo(() => {
    const lista = correlacao?.resultados ?? [];
    if (ordem === "correlacao") return lista;
    // Ibovespa não tem valor "sem o Ibovespa" e vai para o fim
    return [...lista].sort((a, b) => (b.correlacao_sem_mercado ?? -2) - (a.correlacao_sem_mercado ?? -2));
  }, [correlacao, ordem]);

  const isRefreshing = status?.running || refresh.isPending;
  const lastUpdated = status?.last_updated ? new Date(status.last_updated + "Z").toLocaleString("pt-BR") : null;

  const thClass = "px-3 py-2 text-left text-xs font-medium text-gray-400 uppercase tracking-wide align-bottom";
  const tdClass = "px-3 py-2 text-sm text-gray-300 whitespace-nowrap tabular-nums";

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <Network className="w-6 h-6 text-green-400" />
            <h1 className="text-2xl font-bold text-white">Correlação de setores</h1>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            O que acontece com os outros setores quando um sobe ou cai ·{" "}
            {lastUpdated ? `histórico de preços de ${lastUpdated}` : "nenhum histórico em cache ainda"}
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
              {status?.running ? `Baixando histórico... ${status.processed}/${status.total}` : "Iniciando..."}
            </>
          ) : (
            <>
              <RefreshCw className="w-4 h-4" />
              Atualizar Dados
            </>
          )}
        </button>
      </div>

      {!atualizado && !isRefreshing && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-4 text-sm text-gray-300">
          Clique em <strong>Atualizar Dados</strong> para baixar o histórico diário de todas as ações dos setores
          (desde o início disponível no Yahoo Finance). Leva alguns minutos na primeira vez.
        </div>
      )}

      {/* Filtros */}
      <div className="flex flex-wrap items-end gap-4">
        <label className="text-sm text-gray-400">
          <span className="block mb-1">Setor base</span>
          <select
            value={base}
            onChange={(e) => {
              setBase(e.target.value);
              setAberto(null);
            }}
            className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-green-500"
          >
            {(setoresComDado.length > 0 ? setoresComDado.map((s) => s.setor) : [BASE_PADRAO]).map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </label>

        <div className="text-sm text-gray-400">
          <span className="block mb-1">Comparar retornos por</span>
          <div className="flex rounded-lg border border-gray-700 overflow-hidden">
            {FREQUENCIAS.map((f) => (
              <button
                key={f.id}
                onClick={() => setFrequencia(f.id)}
                className={`px-3 py-2 text-sm ${frequencia === f.id ? "bg-green-700 text-white" : "bg-gray-800 text-gray-300 hover:bg-gray-700"}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <label className="text-sm text-gray-400">
          <span className="block mb-1">Período</span>
          <select
            value={anos ?? ""}
            onChange={(e) => setAnos(e.target.value === "" ? null : Number(e.target.value))}
            className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-green-500"
          >
            {PERIODOS.map((p) => (
              <option key={p.label} value={p.anos ?? ""}>{p.label}</option>
            ))}
          </select>
        </label>

        <label className="text-sm text-gray-400">
          <span className="block mb-1">Ordenar por</span>
          <select
            value={ordem}
            onChange={(e) => setOrdem(e.target.value as "correlacao" | "sem_mercado")}
            className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-green-500"
          >
            <option value="correlacao">Correlação</option>
            <option value="sem_mercado">Correlação sem o Ibovespa</option>
          </select>
        </label>

        <label className="text-sm text-gray-400">
          <span className="block mb-1">Se {base} andar (%)</span>
          <input
            type="number"
            step="0.5"
            value={movimento}
            onChange={(e) => setMovimento(Number(e.target.value))}
            className="w-24 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-green-500"
          />
        </label>
      </div>

      <div className="flex gap-2 text-xs text-gray-500 bg-gray-900/60 border border-gray-800 rounded-lg p-3">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <p>
          Cada setor é a média simples das ações dele (lista abaixo). <strong className="text-gray-300">Correlação</strong>{" "}
          vai de −1 (andam ao contrário) a +1 (andam juntos). <strong className="text-gray-300">Efeito</strong> é quanto o
          setor anda, em média, {periodo === "semana" ? "na mesma semana" : `no mesmo ${periodo}`} em que {base} anda {formatNumber(movimento, 1)}% (beta × movimento).{" "}
          <strong className="text-gray-300">Sem o Ibovespa</strong> tira a parte que vem da bolsa toda subir ou cair junto:
          é onde aparecem as relações próprias entre os setores. <strong className="text-gray-300">{periodo === "mês" ? "Mês" : periodo === "dia" ? "Dia" : "Semana"} seguinte</strong>{" "}
          mede se o movimento de {base} antecipa o do outro setor (perto de 0 = não antecipa). Retornos com proventos
          reinvestidos. Correlação passada não garante o futuro.
        </p>
      </div>

      {error && <p className="text-sm text-red-400">{(error as Error).message}</p>}

      {primeiro && (
        <p className="text-sm text-gray-300">
          Desde {dataBR(primeiro.inicio)} ({primeiro.periodos} {periodo === "mês" ? "meses" : periodo + "s"}
          {" "}com dado), o setor que mais anda junto com {base} é <strong>{primeiro.setor}</strong> (correlação{" "}
          {formatNumber(primeiro.correlacao)}). Clique numa linha para ver os gráficos.
        </p>
      )}

      {/* Tabela do setor base contra os outros */}
      <div className="overflow-x-auto rounded-lg border border-gray-800">
        <table className="w-full">
          <thead className="bg-gray-900">
            <tr>
              <th className={thClass}>Setor</th>
              <th className={thClass}>Correlação</th>
              <th className={thClass}>Relação</th>
              <th className={thClass} title="beta × movimento">Efeito se {base} {movimento >= 0 ? "subir" : "cair"} {formatNumber(Math.abs(movimento), 1)}%</th>
              <th className={thClass}>Média quando {base} sobe</th>
              <th className={thClass}>Média quando {base} cai</th>
              <th className={thClass}>Mesma direção</th>
              <th className={thClass}>Sem o Ibovespa</th>
              <th className={thClass}>{periodo === "mês" ? "Mês" : periodo === "dia" ? "Dia" : "Semana"} seguinte</th>
              <th className={thClass}>Desde</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && atualizado && (
              <tr>
                <td colSpan={10} className="p-6 text-center text-sm text-gray-500">
                  <Loader2 className="w-4 h-4 animate-spin inline mr-2" />Calculando...
                </td>
              </tr>
            )}
            {resultados.map((r) => {
              const efeito = r.beta !== null ? r.beta * movimento : null;
              const expandido = aberto === r.setor;
              return (
                <Fragment key={r.setor}>
                  <tr
                    onClick={() => setAberto(expandido ? null : r.setor)}
                    className="border-t border-gray-800 hover:bg-gray-900/80 cursor-pointer"
                  >
                    <td className={`${tdClass} text-white font-medium`}>
                      <span className="inline-flex items-center gap-1">
                        {expandido ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4 text-gray-500" />}
                        {r.setor}
                      </span>
                    </td>
                    <td className={tdClass}><BarraCorrelacao valor={r.correlacao} /></td>
                    <td className={`${tdClass} text-gray-400`}>{descreverCorrelacao(r.correlacao)}</td>
                    <td className={`${tdClass} ${corTexto(efeito)} font-medium`}>{sinal(efeito)}</td>
                    <td className={`${tdClass} ${corTexto(r.media_quando_sobe)}`}>{sinal(r.media_quando_sobe)}</td>
                    <td className={`${tdClass} ${corTexto(r.media_quando_cai)}`}>{sinal(r.media_quando_cai)}</td>
                    <td className={tdClass}>{formatPercent(r.mesma_direcao, 0)}</td>
                    <td className={tdClass} title={descreverCorrelacao(r.correlacao_sem_mercado)}>
                      {r.setor === "Ibovespa" ? "—" : formatNumber(r.correlacao_sem_mercado)}
                    </td>
                    <td className={tdClass}>{formatNumber(r.correlacao_defasada)}</td>
                    <td className={`${tdClass} text-gray-500`}>{r.inicio.slice(0, 4)}</td>
                  </tr>
                  {expandido && (
                    <tr>
                      <td colSpan={10} className="p-0">
                        <DetalhePar base={base} alvo={r.setor} frequencia={frequencia} anos={anos} atualizado={atualizado} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {primeiro && primeiro.media_base_sobe !== null && primeiro.media_base_cai !== null && (
        <p className="text-xs text-gray-500">
          Para comparar: nos {periodo === "mês" ? "meses" : periodo + "s"} de alta, {base} subiu em média{" "}
          {sinal(primeiro.media_base_sobe)}; nos de queda, caiu em média {sinal(primeiro.media_base_cai)}.
        </p>
      )}

      {/* Matriz */}
      {matriz && matriz.setores.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-lg font-semibold text-white">Matriz de correlação (todos os setores)</h2>
          <p className="text-xs text-gray-500">
            Azul = andam juntos, vermelho = andam ao contrário, cinza = sem relação. Clique numa célula para abrir o par.
          </p>
          <div className="overflow-x-auto rounded-lg border border-gray-800">
            <table className="text-xs border-separate" style={{ borderSpacing: 2 }}>
              <thead>
                <tr>
                  <th />
                  {matriz.setores.map((s) => (
                    <th key={s} className="h-36 align-bottom px-0.5 font-normal text-gray-400">
                      <div className="[writing-mode:vertical-rl] rotate-180 whitespace-nowrap mx-auto">{s}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matriz.setores.map((linha, i) => (
                  <tr key={linha}>
                    <th className="pr-2 text-right font-normal text-gray-400 whitespace-nowrap">{linha}</th>
                    {matriz.valores[i].map((v, j) => {
                      const coluna = matriz.setores[j];
                      const clicavel = linha !== coluna && linha !== "Ibovespa";
                      return (
                        <td
                          key={coluna}
                          title={`${linha} × ${coluna}: ${v === null ? "sem dado" : `${formatNumber(v)} (${descreverCorrelacao(v)})`}`}
                          onClick={() => {
                            if (!clicavel) return;
                            setBase(linha);
                            setAberto(coluna);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                          style={{ backgroundColor: corCorrelacao(v) }}
                          className={`w-9 h-7 text-center rounded tabular-nums text-gray-100 ${clicavel ? "cursor-pointer hover:ring-2 hover:ring-white/70" : ""} ${linha === base ? "font-bold" : ""}`}
                        >
                          {v === null ? "" : v.toFixed(2).replace("0.", ".").replace("-.", "−.").replace("1.00", "1")}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Composição */}
      {setores.length > 0 && (
        <details className="bg-gray-900/60 border border-gray-800 rounded-lg p-4">
          <summary className="cursor-pointer text-sm text-gray-300 font-medium">Ações de cada setor</summary>
          <ul className="mt-3 grid md:grid-cols-2 gap-x-8 gap-y-2 text-sm">
            {setores.map((s) => (
              <li key={s.setor}>
                <span className="text-white">{s.setor}</span>
                {s.inicio && <span className="text-gray-500"> · desde {s.inicio.slice(0, 4)}</span>}
                <br />
                <span className="text-gray-400">{s.tickers.join(", ") || "nenhuma com dado"}</span>
                {s.sem_dado.length > 0 && (
                  <span className="text-gray-600" title="Sem cotação no Yahoo (fechou o capital ou mudou de ticker)">
                    {" "}· sem dado: {s.sem_dado.join(", ")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
