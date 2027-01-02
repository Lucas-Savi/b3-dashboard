import { BookOpen, ChevronDown, ChevronRight, Info, Loader2, RefreshCw } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useExperiencias, useExperienciasStatus, useRefreshExperiencias } from "../hooks/useExperiencias";
import { formatBRL, formatNumber, formatPercent } from "../lib/formatters";
import type { ExperienciaCriterio, ExperienciaResumo, ExperienciasParams, ExperienciasResponse } from "../types";

// Paleta categórica validada para o fundo escuro (ordem fixa: a cor segue o critério)
const CORES = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
const COR_MERCADO = "#9ca3af";
const COR_IBOV = "#e5e7eb";

const PRAZOS = [1, 3, 5];
const TAMANHOS = [10, 20, 30, 50];
const VOLUMES = [0.5, 1, 5, 10];

type Periodo = "maximo" | "comum";
type Ordem = "livro" | "desempenho";

// Como mostrar o valor de cada critério na carteira de hoje
const VALOR_CRITERIO: Record<string, (v: number | null) => string> = {
  pl_baixo: (v) => (v === null ? "—" : `P/L ${formatNumber(v)}`),
  dy_alto: (v) => (v === null ? "—" : `DY ${formatPercent(v)}`),
  dividendos_longos: (v) => (v === null ? "—" : `${v} anos`),
  empresa_grande: (v) => (v === null ? "—" : `${formatNumber(v / 1e9)} bi de ações`),
  financeira_forte: (v) => (v === null ? "—" : `Liquidez ${formatNumber(v)}`),
  preco_baixo: (v) => formatBRL(v),
  longe_do_maximo: (v) => (v === null ? "—" : `${formatPercent(v, 0)} do máximo`),
  qualidade: (v) => (v === null ? "—" : `Nota ${formatNumber(v, 0)}`),
};

function pctColor(v: number | null): string | undefined {
  if (v === null) return "#6b7280";
  return v >= 0 ? "#4ade80" : "#f87171";
}

function Botoes<T extends string | number>({
  opcoes,
  valor,
  onChange,
  rotulo,
}: {
  opcoes: T[];
  valor: T;
  onChange: (v: T) => void;
  rotulo: (v: T) => string;
}) {
  return (
    <div className="flex gap-1">
      {opcoes.map((o) => (
        <button
          key={String(o)}
          onClick={() => onChange(o)}
          className={`px-3 py-1.5 rounded text-sm transition-colors ${
            o === valor ? "bg-green-600 text-white" : "bg-gray-800 text-gray-300 hover:bg-gray-700"
          }`}
        >
          {rotulo(o)}
        </button>
      ))}
    </div>
  );
}

// R$ 100 investidos no primeiro junho comum, remontando cada carteira todo junho
function Curva({ dados, inicio, ocultos, onToggle }: {
  dados: ExperienciasResponse;
  inicio: number;
  ocultos: Set<string>;
  onToggle: (id: string) => void;
}) {
  const linhas = useMemo(() => {
    const anos = dados.anos.filter((a) => a.ano >= inicio);
    const porCriterio = new Map(dados.criterios.map((c) => [c.id, new Map(c.anos.map((a) => [a.ano, a.retorno]))]));
    const acumulado: Record<string, number> = { mercado: 100, ibov: 100 };
    for (const c of dados.criterios) acumulado[c.id] = 100;
    const pontos: Record<string, number | string | null>[] = [
      { ano: `jun/${inicio}`, ...Object.fromEntries(Object.keys(acumulado).map((k) => [k, 100])) },
    ];
    for (const a of anos) {
      const ponto: Record<string, number | string | null> = { ano: `jun/${a.ano + 1}` };
      acumulado.mercado *= 1 + (a.universo ?? 0) / 100;
      ponto.mercado = Math.round(acumulado.mercado);
      if (a.ibov !== null) acumulado.ibov *= 1 + a.ibov / 100;
      ponto.ibov = a.ibov !== null ? Math.round(acumulado.ibov) : null;
      for (const c of dados.criterios) {
        const r = porCriterio.get(c.id)?.get(a.ano);
        if (r === undefined || r === null) {
          ponto[c.id] = null;
          continue;
        }
        acumulado[c.id] *= 1 + r / 100;
        ponto[c.id] = Math.round(acumulado[c.id]);
      }
      pontos.push(ponto);
    }
    return pontos;
  }, [dados, inicio]);

  const series = [
    ...dados.criterios.map((c, i) => ({ id: c.id, nome: `${c.numero}. ${c.nome}`, cor: CORES[i % CORES.length], tracejado: undefined })),
    { id: "mercado", nome: "Mercado (todas, peso igual)", cor: COR_MERCADO, tracejado: "6 4" },
    { id: "ibov", nome: "Ibovespa", cor: COR_IBOV, tracejado: "2 3" },
  ];

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-lg p-4">
      <div className="flex items-baseline justify-between mb-2 flex-wrap gap-2">
        <h2 className="text-sm font-semibold text-white">R$ 100 investidos em junho de {inicio}</h2>
        <p className="text-xs text-gray-500">Carteira remontada todo fim de junho · escala log · clique na legenda para esconder</p>
      </div>
      <ResponsiveContainer width="100%" height={340}>
        <LineChart data={linhas} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#1f2937" vertical={false} />
          <XAxis dataKey="ano" tick={{ fill: "#9ca3af", fontSize: 11 }} stroke="#374151" />
          <YAxis
            scale="log"
            domain={["auto", "auto"]}
            tick={{ fill: "#9ca3af", fontSize: 11 }}
            stroke="#374151"
            tickFormatter={(v: number) => `R$ ${v}`}
            width={70}
          />
          <Tooltip
            contentStyle={{ background: "#111827", border: "1px solid #374151", fontSize: 12 }}
            labelStyle={{ color: "#e5e7eb" }}
            itemStyle={{ color: "#e5e7eb" }}
            itemSorter={(item) => -(Number(item.value) || 0)}
            formatter={(v: number, nome: string) => [formatBRL(v), series.find((s) => s.id === nome)?.nome ?? nome]}
          />
          {series.filter((s) => !ocultos.has(s.id)).map((s) => (
            <Line
              key={s.id}
              dataKey={s.id}
              stroke={s.cor}
              strokeWidth={2}
              strokeDasharray={s.tracejado}
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
        {series.map((s) => (
          <button
            key={s.id}
            onClick={() => onToggle(s.id)}
            className={`flex items-center gap-1.5 text-xs ${ocultos.has(s.id) ? "text-gray-600" : "text-gray-300"}`}
          >
            <svg width="18" height="6">
              <line x1="0" y1="3" x2="18" y2="3" stroke={ocultos.has(s.id) ? "#374151" : s.cor} strokeWidth="2" strokeDasharray={s.tracejado} />
            </svg>
            {s.nome}
          </button>
        ))}
      </div>
    </div>
  );
}

function Detalhe({ c, dados }: { c: ExperienciaCriterio; dados: ExperienciasResponse }) {
  const mercado = new Map(dados.anos.map((a) => [a.ano, a]));
  const th = "px-3 py-1.5 text-left text-xs font-medium text-gray-500 whitespace-nowrap";
  const td = "px-3 py-1.5 text-xs whitespace-nowrap";
  const formatar = VALOR_CRITERIO[c.id] ?? ((v: number | null) => formatNumber(v));
  return (
    <div className="px-4 py-4 bg-gray-950/60 grid lg:grid-cols-[3fr_2fr] gap-6">
      <div>
        <p className="text-xs text-gray-400 mb-1">
          <span className="text-gray-500">No livro:</span> “{c.livro}”.
        </p>
        <p className="text-xs text-gray-400 mb-3">
          <span className="text-gray-500">Aqui:</span> {c.regra}
        </p>
        {c.anos.length === 0 ? (
          <p className="text-xs text-gray-500">Sem dados suficientes em nenhum ano.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="text-gray-300">
              <thead>
                <tr>
                  <th className={th}>Compra</th>
                  <th className={th}>Ações</th>
                  <th className={th}>1 ano</th>
                  <th className={th}>Mercado</th>
                  <th className={th}>Ibovespa</th>
                  <th className={th} title="% das carteiras sorteadas ao acaso, do mesmo tamanho, que ficaram abaixo">
                    vs. sorteio
                  </th>
                  <th className={th}>{dados.prazo} anos</th>
                  <th className={th}>Mercado {dados.prazo} anos</th>
                </tr>
              </thead>
              <tbody>
                {c.anos.map((a) => {
                  const m = mercado.get(a.ano);
                  return (
                    <tr key={a.ano} title={a.acoes.join(", ")}>
                      <td className={`${td} text-gray-400`}>jun/{a.ano}</td>
                      <td className={`${td} text-gray-400`}>{a.n}</td>
                      <td className={`${td} font-medium`} style={{ color: pctColor(a.retorno) }}>{formatPercent(a.retorno)}</td>
                      <td className={td} style={{ color: pctColor(m?.universo ?? null) }}>{formatPercent(m?.universo ?? null)}</td>
                      <td className={td} style={{ color: pctColor(m?.ibov ?? null) }}>{formatPercent(m?.ibov ?? null)}</td>
                      <td className={`${td} text-gray-400`}>{a.percentil_sorteio === null ? "—" : `${formatNumber(a.percentil_sorteio, 0)}%`}</td>
                      <td className={`${td} font-medium`} style={{ color: pctColor(a.retorno_prazo) }}>{formatPercent(a.retorno_prazo)}</td>
                      <td className={td} style={{ color: pctColor(m?.universo_prazo ?? null) }}>{formatPercent(m?.universo_prazo ?? null)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="text-xs text-gray-600 mt-2">Passe o mouse numa linha para ver as ações daquele ano.</p>
          </div>
        )}
      </div>
      <div>
        <p className="text-xs font-semibold text-gray-300 mb-2">
          Carteira de hoje ({dados.mes_selecao_atual ? dados.mes_selecao_atual.split("-").reverse().join("/") : "—"})
        </p>
        {c.selecao_atual.length === 0 ? (
          <p className="text-xs text-gray-500">Sem dados para montar a carteira hoje.</p>
        ) : (
          <ol className="text-xs space-y-1 max-h-96 overflow-y-auto pr-2">
            {c.selecao_atual.map((s, i) => (
              <li key={s.ticker} className="flex items-baseline gap-2">
                <span className="text-gray-600 w-5 text-right">{i + 1}</span>
                <Link to={`/acao/${s.ticker}`} className="text-green-400 hover:underline font-medium w-14">
                  {s.ticker}
                </Link>
                <span className="text-gray-400 truncate flex-1" title={s.empresa ?? ""}>{s.empresa ?? ""}</span>
                <span className="text-gray-300 whitespace-nowrap">{formatar(s.valor)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

function Resumo({ r, prazo }: { r: ExperienciaResumo | null; prazo: number }) {
  const td = "px-3 py-2.5 text-sm whitespace-nowrap";
  if (!r) {
    return (
      <td colSpan={9} className={`${td} text-gray-500`}>
        Sem dados (os critérios da CVM precisam de "Atualizar dados")
      </td>
    );
  }
  return (
    <>
      <td className={`${td} text-gray-400`}>
        {r.ano_inicio}–{r.ano_fim}
        <span className="text-gray-600"> · {r.anos}a</span>
      </td>
      <td className={`${td} font-semibold`} style={{ color: pctColor(r.cagr) }}>{formatPercent(r.cagr)}</td>
      <td className={td} style={{ color: pctColor(r.cagr_real) }}>{formatPercent(r.cagr_real)}</td>
      <td className={`${td} text-gray-300`}>{formatPercent(r.cagr_universo)}</td>
      <td className={`${td} text-gray-300`}>{formatPercent(r.cagr_ibov)}</td>
      <td className={`${td} font-medium`} style={{ color: pctColor(r.excesso_universo) }}>
        {r.excesso_universo !== null && r.excesso_universo > 0 ? "+" : ""}
        {formatPercent(r.excesso_universo)}
      </td>
      <td className={`${td} text-gray-300`}>{formatPercent(r.pct_anos_bate_universo, 0)}</td>
      <td className={`${td} text-gray-300`}>{r.percentil_sorteio === null ? "—" : `${formatNumber(r.percentil_sorteio, 0)}%`}</td>
      <td
        className={`${td} text-gray-300`}
        title={
          r.experiencias > 0
            ? `${formatPercent(r.pct_experiencias_bate_universo, 0)} das ${r.experiencias} experiências de ${prazo} anos ficaram acima do mercado`
            : undefined
        }
      >
        {r.experiencias > 0 ? (
          <>
            {formatPercent(r.experiencia_media_anual)}
            <span className="text-gray-500"> vs {formatPercent(r.experiencia_universo_anual)}</span>
          </>
        ) : (
          <span className="text-gray-500">sem {prazo} anos completos</span>
        )}
      </td>
    </>
  );
}

export default function ExperienciasGraham() {
  const [params, setParams] = useState<ExperienciasParams>({ n: 30, prazo: 3, volume_minimo: 1_000_000 });
  const [periodo, setPeriodo] = useState<Periodo>("maximo");
  const [ordem, setOrdem] = useState<Ordem>("livro");
  const [aberto, setAberto] = useState<string | null>(null);
  const [ocultos, setOcultos] = useState<Set<string>>(new Set());

  const { data: status } = useExperienciasStatus();
  const refresh = useRefreshExperiencias();
  const temDados = (status?.cached_count ?? 0) > 0;
  const { data, isLoading, isFetching, error } = useExperiencias(params, temDados && !status?.running);

  const resumoDe = (c: ExperienciaCriterio) => (periodo === "comum" ? c.resumo_comum : c.resumo);
  const criterios = useMemo(() => {
    const lista = [...(data?.criterios ?? [])];
    if (ordem === "desempenho") {
      lista.sort((a, b) => (resumoDe(b)?.excesso_universo ?? -1e9) - (resumoDe(a)?.excesso_universo ?? -1e9));
    }
    return lista;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, ordem, periodo]);

  const inicioCurva = useMemo(() => {
    if (!data) return null;
    if (data.ano_inicio_comum) return data.ano_inicio_comum;
    const primeiros = data.criterios.filter((c) => c.anos.length).map((c) => c.anos[0].ano);
    return primeiros.length ? Math.max(...primeiros) : null;
  }, [data]);

  const rodando = status?.running || refresh.isPending;
  const th = "px-3 py-2 text-left text-xs font-medium text-gray-400 whitespace-nowrap";

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <BookOpen size={22} className="text-green-400" /> Experiências de Graham
          </h1>
          <p className="text-sm text-gray-400 mt-1 max-w-3xl">
            Em “O Investidor Inteligente”, Graham montou carteiras de 30 ações por 8 critérios simples, compradas em 30/06/1968
            e reavaliadas em 30/06/1971. Aqui a mesma experiência é repetida em todo fim de junho com dados, nas ações da B3,
            e comparada com o mercado (todas as ações líquidas com peso igual), o Ibovespa e carteiras sorteadas ao acaso.
          </p>
        </div>
        <div className="text-right">
          <button
            onClick={() => refresh.mutate()}
            disabled={rodando}
            className="flex items-center gap-2 bg-gray-800 hover:bg-gray-700 disabled:opacity-60 text-white text-sm px-4 py-2 rounded-lg"
          >
            <RefreshCw size={14} className={rodando ? "animate-spin" : ""} />
            {rodando ? "Atualizando…" : "Atualizar dados"}
          </button>
          <p className="text-xs text-gray-500 mt-1">
            {status?.running
              ? status.etapa ?? `${status.processed}/${status.total}`
              : temDados
                ? `${status?.cached_count} ações · ${status?.empresas_cvm} empresas na CVM`
                : "Baixa cotações desde 2000 e balanços da CVM (alguns minutos)"}
          </p>
          {status?.erro_cvm && !status.running && (
            <p className="text-xs text-amber-400 mt-1 max-w-xs">CVM indisponível: critérios 1, 4, 5 e 8 ficam sem dados.</p>
          )}
        </div>
      </div>

      <div className="bg-gray-900 border border-gray-800 rounded-lg p-4 flex flex-wrap gap-6 items-end">
        <div>
          <label className="block text-xs text-gray-400 mb-1">Ações por carteira</label>
          <Botoes opcoes={TAMANHOS} valor={params.n} onChange={(n) => setParams({ ...params, n })} rotulo={(v) => String(v)} />
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Prazo de cada experiência</label>
          <Botoes
            opcoes={PRAZOS}
            valor={params.prazo}
            onChange={(prazo) => setParams({ ...params, prazo })}
            rotulo={(v) => `${v} ${v === 1 ? "ano" : "anos"}`}
          />
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Volume mínimo (R$ mi/dia)</label>
          <Botoes
            opcoes={VOLUMES}
            valor={params.volume_minimo / 1e6}
            onChange={(v) => setParams({ ...params, volume_minimo: v * 1e6 })}
            rotulo={(v) => formatNumber(v, v < 1 ? 1 : 0)}
          />
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Período</label>
          <Botoes
            opcoes={["maximo", "comum"] as Periodo[]}
            valor={periodo}
            onChange={setPeriodo}
            rotulo={(v) => (v === "maximo" ? "Máximo de cada critério" : `Mesmo para todos${data?.ano_inicio_comum ? ` (desde ${data.ano_inicio_comum})` : ""}`)}
          />
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Ordem</label>
          <Botoes
            opcoes={["livro", "desempenho"] as Ordem[]}
            valor={ordem}
            onChange={setOrdem}
            rotulo={(v) => (v === "livro" ? "Do livro" : "Melhor vs. mercado")}
          />
        </div>
        {isFetching && <Loader2 size={16} className="animate-spin text-gray-400 mb-2" />}
      </div>

      {!temDados && !rodando && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-6 text-sm text-gray-400">
          Clique em <span className="text-white">Atualizar dados</span> para baixar o histórico mensal de todas as ações (Yahoo,
          desde 2000) e os balanços anuais da CVM (desde 2009).
        </div>
      )}
      {error && <p className="text-red-400 text-sm">{String(error)}</p>}
      {isLoading && temDados && (
        <div className="flex items-center gap-2 text-gray-400 text-sm">
          <Loader2 size={16} className="animate-spin" /> Calculando as experiências…
        </div>
      )}

      {data && data.criterios.length > 0 && (
        <>
          <div className="bg-gray-900 border border-gray-800 rounded-lg overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-gray-800">
                <tr>
                  <th className={th}>Critério</th>
                  <th className={th}>Período</th>
                  <th className={th} title="Média anual composta, remontando a carteira todo fim de junho">Retorno a.a.</th>
                  <th className={th} title="Descontado o IPCA (Fisher)">Real a.a.</th>
                  <th className={th} title="Todas as ações líquidas do ano, peso igual, nos mesmos anos">Mercado a.a.</th>
                  <th className={th}>Ibovespa a.a.</th>
                  <th className={th}>vs. mercado</th>
                  <th className={th}>Anos acima</th>
                  <th className={th} title="% de 2.000 estratégias que sorteiam as ações ao acaso todo ano (mesmo tamanho, mesmos anos) que renderam menos">
                    vs. sorteio
                  </th>
                  <th className={th} title={`Como a de Graham: compra em junho e segura ${data.prazo} anos. Média anual da carteira vs. mercado (passe o mouse para ver quantas ficaram acima)`}>
                    Experiências de {data.prazo} {data.prazo === 1 ? "ano" : "anos"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {criterios.map((c) => {
                  const cor = CORES[(c.numero - 1) % CORES.length];
                  return (
                    <Fragment key={c.id}>
                      <tr
                        onClick={() => setAberto(aberto === c.id ? null : c.id)}
                        className="border-b border-gray-800/60 hover:bg-gray-800/40 cursor-pointer"
                      >
                        <td className="px-3 py-2.5 text-sm text-white whitespace-nowrap" title={`No livro: ${c.livro}`}>
                          <span className="inline-flex items-center gap-2">
                            {aberto === c.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: cor }} />
                            {c.numero}. {c.nome}
                          </span>
                        </td>
                        <Resumo r={resumoDe(c)} prazo={data.prazo} />
                      </tr>
                      {aberto === c.id && (
                        <tr>
                          <td colSpan={10}>
                            <Detalhe c={c} dados={data} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {inicioCurva !== null && (
            <Curva
              dados={data}
              inicio={inicioCurva}
              ocultos={ocultos}
              onToggle={(id) => {
                const novo = new Set(ocultos);
                if (novo.has(id)) novo.delete(id);
                else novo.add(id);
                setOcultos(novo);
              }}
            />
          )}

          <div className="bg-gray-900 border border-gray-800 rounded-lg p-4 text-xs text-gray-400 space-y-1.5">
            <p className="flex items-center gap-1.5 text-gray-300 font-medium">
              <Info size={14} /> Como é calculado
            </p>
            <p>
              Todo fim de junho, o universo são as ações com volume médio ≥ {formatBRL(data.volume_minimo)}/dia nos três meses
              anteriores, uma classe por empresa (a mais negociada). Cada critério escolhe {data.n} ações (ou 1/3 do universo,
              se for menor; anos com menos de 5 ficam fora) e a carteira tem pesos iguais. Retorno total, com proventos
              reinvestidos (Yahoo). Se a ação some do Yahoo no meio do prazo, conta até a última cotação.
            </p>
            <p>
              Critérios 1, 4, 5 e 8 usam as DFPs da CVM do ano anterior (publicadas até março), anos com dados:{" "}
              {data.anos_com_cvm.length ? `${data.anos_com_cvm[0]}–${data.anos_com_cvm[data.anos_com_cvm.length - 1]}` : "nenhum"}.
              Os de preço começam em 2000 e os de dividendos quando o Yahoo passa a ter proventos (2005–2010). Cada critério
              só conta nos anos com ações suficientes, por isso os períodos diferem; “Mesmo para todos” compara no mesmo período.
            </p>
            <p>
              Viés de sobrevivência: o Yahoo só tem as ações negociadas hoje. Empresas que quebraram ou saíram da bolsa não
              entram nem nos critérios nem no mercado, então os retornos absolutos ficam otimistas; a comparação entre
              critérios e com o mercado sofre menos. Não é recomendação de investimento.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
