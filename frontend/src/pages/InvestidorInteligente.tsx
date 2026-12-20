import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  HelpCircle,
  Info,
  Loader2,
  Minus,
  RefreshCw,
  X,
} from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useInvestidorInteligente, useRefreshScreener, useScreenerStatus } from "../hooks/useScreener";
import { formatBRL, formatLargeNumber, formatNumber, formatPercent } from "../lib/formatters";
import type { CriterioLivro, InvestidorInteligenteEntry, PerfilGraham, StatusCriterio } from "../types";

type Mostrar = "aprovadas" | "falta1" | "todas";

const PERFIS: { id: PerfilGraham; label: string; capitulo: string; resumo: string }[] = [
  {
    id: "defensivo",
    label: "Investidor defensivo",
    capitulo: "Capítulo 14",
    resumo:
      "Para quem quer segurança e pouco trabalho: empresas grandes, sólidas, com lucro estável, dividendos " +
      "há décadas e preço moderado. Sete critérios.",
  },
  {
    id: "empreendedor",
    label: "Investidor empreendedor",
    capitulo: "Capítulo 15",
    resumo:
      "Para quem se dedica a garimpar: abre mão do tamanho e do longo histórico, mas exige preço perto do " +
      "patrimônio tangível. Cinco critérios.",
  },
  {
    id: "netnet",
    label: "Barganhas (net-nets)",
    capitulo: "Capítulo 15",
    resumo:
      "O método favorito de Graham: comprar abaixo de 2/3 do capital de giro líquido depois de descontar " +
      "todas as dívidas (NCAV), como se a fábrica viesse de graça.",
  },
];

const RECEITA_MIN_PADRAO_BI = 4;

// Cabeçalho curto de cada critério na tabela (o nome completo fica no title)
function rotuloCriterio(id: string, perfil: PerfilGraham): string {
  const rotulos: Record<string, string> = {
    tamanho: "Tamanho",
    situacao: "Finanças",
    estabilidade: "Lucro estável",
    dividendos: "Dividendos",
    crescimento: "Crescimento",
    pl: "P/L ≤ 15",
    pvpa: "P/VPA",
    ncav: "NCAV > 0",
    preco: perfil === "netnet" ? "≤ 2/3 NCAV" : "< 120% VPA tang.",
  };
  return rotulos[id] ?? id;
}

const STATUS_LABEL: Record<StatusCriterio, string> = {
  ok: "Atende",
  falha: "Não atende",
  sem_dado: "Sem dado",
  na: "Não se aplica",
};

function StatusIcon({ status }: { status: StatusCriterio }) {
  if (status === "ok") return <Check className="w-4 h-4 text-green-400" aria-label="Atende" />;
  if (status === "falha") return <X className="w-4 h-4 text-red-400" aria-label="Não atende" />;
  if (status === "sem_dado") return <HelpCircle className="w-4 h-4 text-gray-600" aria-label="Sem dado" />;
  return <Minus className="w-4 h-4 text-gray-600" aria-label="Não se aplica" />;
}

function CriteriosBadge({ e }: { e: InvestidorInteligenteEntry }) {
  const cor = e.aprovado
    ? "bg-green-900 text-green-300"
    : e.aplicaveis - e.atendidos === 1
      ? "bg-yellow-900 text-yellow-300"
      : "bg-gray-800 text-gray-400";
  return (
    <span className={`${cor} text-xs px-2 py-0.5 rounded-full font-medium`}>
      {e.atendidos}/{e.aplicaveis}
    </span>
  );
}

function razao(preco: number | null, base: number | null): number | null {
  if (preco === null || base === null || base <= 0) return null;
  return (preco / base) * 100;
}

// Colunas de números que mudam conforme o perfil
function colunasPerfil(perfil: PerfilGraham): { label: string; valor: (e: InvestidorInteligenteEntry) => string }[] {
  if (perfil === "defensivo") {
    return [
      { label: "P/L 3 anos", valor: (e) => formatNumber(e.pl_medio_3a) },
      { label: "P/VPA", valor: (e) => formatNumber(e.pvpa) },
      { label: "DY 12M", valor: (e) => formatPercent(e.dy_12m) },
      { label: "Receita", valor: (e) => formatLargeNumber(e.receita) },
    ];
  }
  if (perfil === "empreendedor") {
    return [
      { label: "P/L", valor: (e) => formatNumber(e.pl) },
      { label: "VPA tangível", valor: (e) => formatBRL(e.vpa_tangivel) },
      { label: "Preço/VPA tang.", valor: (e) => formatPercent(razao(e.price, e.vpa_tangivel), 0) },
      { label: "DY 12M", valor: (e) => formatPercent(e.dy_12m) },
    ];
  }
  return [
    { label: "NCAV/ação", valor: (e) => formatBRL(e.ncav_acao) },
    { label: "Preço/NCAV", valor: (e) => formatPercent(razao(e.price, e.ncav_acao), 0) },
    { label: "P/L", valor: (e) => formatNumber(e.pl) },
    { label: "P/VPA", valor: (e) => formatNumber(e.pvpa) },
  ];
}

function exportCSV(data: InvestidorInteligenteEntry[], perfil: PerfilGraham) {
  const nomes = data[0]?.criterios.map((c) => c.nome) ?? [];
  const headers = ["Posição", "Ticker", "Empresa", "Setor", "Preço", "Critérios atendidos", ...nomes];
  const rows = data.map((e) => [
    e.posicao,
    e.ticker,
    e.company_name ?? "",
    e.sector ?? "",
    e.price ?? "",
    `${e.atendidos}/${e.aplicaveis}`,
    ...e.criterios.map((c) => `${STATUS_LABEL[c.status]} (${c.detalhe})`),
  ]);
  const csv = [headers, ...rows].map((r) => r.join(";")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `investidor-inteligente-${perfil}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function Detalhe({ e, criterios }: { e: InvestidorInteligenteEntry; criterios: CriterioLivro[] }) {
  return (
    <div className="grid md:grid-cols-[auto_1fr] gap-6 p-4 bg-gray-950/60">
      {e.lucros.length > 0 && (
        <div>
          <p className="text-xs text-gray-400 mb-1">Lucro por ação (Yahoo Finance)</p>
          <table className="text-sm">
            <tbody>
              {e.lucros.map((l) => (
                <tr key={l.ano}>
                  <td className="pr-4 text-gray-500">{l.ano}</td>
                  <td className={(l.lpa ?? l.lucro ?? 0) > 0 ? "text-gray-200" : "text-red-400"}>
                    {l.lpa !== null ? formatBRL(l.lpa) : formatLargeNumber(l.lucro)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {e.anos_dividendos_seguidos !== null && (
            <p className="text-xs text-gray-500 mt-2">
              Dividendos: {e.anos_dividendos_seguidos} anos seguidos
            </p>
          )}
        </div>
      )}
      <ul className="space-y-2">
        {criterios.map((c) => (
          <li key={c.id} className="flex gap-2 text-sm">
            <span className="mt-0.5"><StatusIcon status={c.status} /></span>
            <span>
              <strong className="text-gray-200">{c.nome}</strong>
              <span className="text-gray-500"> · {c.regra}</span>
              <br />
              <span className="text-gray-300">{c.detalhe}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function InvestidorInteligente() {
  const [perfil, setPerfil] = useState<PerfilGraham>("defensivo");
  const [mostrar, setMostrar] = useState<Mostrar>("aprovadas");
  const [receitaMinBi, setReceitaMinBi] = useState<number>(RECEITA_MIN_PADRAO_BI);
  const [aberto, setAberto] = useState<string | null>(null);

  const { data: status } = useScreenerStatus();
  const { data: entries = [], isLoading } = useInvestidorInteligente(
    perfil,
    receitaMinBi * 1e9,
    status?.running ?? false,
  );
  const refresh = useRefreshScreener();

  const filtradas = useMemo(() => {
    if (mostrar === "todas") return entries;
    const folga = mostrar === "falta1" ? 1 : 0;
    return entries.filter((e) => e.aplicaveis - e.atendidos <= folga);
  }, [entries, mostrar]);

  const aprovadas = entries.filter((e) => e.aprovado).length;
  const colunas = colunasPerfil(perfil);
  const nomesCriterios = entries[0]?.criterios.map((c) => ({ id: c.id, nome: c.nome })) ?? [];

  const isRefreshing = status?.running || refresh.isPending;
  const lastUpdated = status?.last_updated
    ? new Date(status.last_updated + "Z").toLocaleString("pt-BR")
    : null;
  // Cache de antes desta aba não tem balanço nem DRE
  const semDemonstrativos =
    !isLoading && entries.length > 0 && entries.every((e) => e.lucros.length === 0);

  const thClass = "px-3 py-2 text-left text-xs font-medium text-gray-400 uppercase tracking-wide whitespace-nowrap";
  const tdClass = "px-3 py-2 text-sm text-gray-300 whitespace-nowrap";

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-green-400" />
            <h1 className="text-2xl font-bold text-white">O Investidor Inteligente</h1>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Seleção de ações pelos critérios do livro de Benjamin Graham ·{" "}
            {lastUpdated ? `dados do screener de ${lastUpdated}` : "nenhum dado em cache ainda"}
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

      <div className="grid md:grid-cols-3 gap-3">
        {PERFIS.map((p) => (
          <button
            key={p.id}
            onClick={() => {
              setPerfil(p.id);
              setAberto(null);
            }}
            aria-pressed={perfil === p.id}
            className={`text-left rounded-xl border p-4 transition-colors ${
              perfil === p.id
                ? "bg-green-950/40 border-green-700"
                : "bg-gray-900 border-gray-800 hover:border-gray-600"
            }`}
          >
            <p className="text-xs text-gray-500">{p.capitulo}</p>
            <p className="font-semibold text-white">{p.label}</p>
            <p className="text-xs text-gray-400 mt-1">{p.resumo}</p>
          </button>
        ))}
      </div>

      <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 text-sm text-gray-400 flex gap-3">
        <Info className="w-5 h-5 text-green-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p>
            Critérios da edição revisada (1973), adaptados aos dados abertos. O Yahoo Finance só dá{" "}
            <strong className="text-gray-200">4 a 5 anos de balanço e resultado</strong>: onde Graham pede 10 anos de
            lucro e de crescimento, vale o período disponível (o crescimento mínimo de +1/3 em 10 anos vira 2,92% ao
            ano). O histórico de dividendos é longo, então os 20 anos seguidos valem.
          </p>
          <p>
            <strong className="text-gray-200">Sem dado</strong> conta como não atendido;{" "}
            <strong className="text-gray-200">não se aplica</strong> (liquidez de bancos e seguradoras) fica fora da
            conta. Clique numa linha para ver o detalhe de cada critério.
          </p>
        </div>
      </div>

      <div className="flex items-end gap-6 flex-wrap">
        <div>
          <p className="text-xs text-gray-400 mb-1">Mostrar</p>
          <div className="flex gap-2">
            {(
              [
                ["aprovadas", "Aprovadas em tudo"],
                ["falta1", "Falta até 1 critério"],
                ["todas", "Todas"],
              ] as [Mostrar, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setMostrar(id)}
                aria-pressed={mostrar === id}
                className={`text-xs px-3 py-1.5 rounded border transition-colors ${
                  mostrar === id
                    ? "bg-green-700 border-green-600 text-white"
                    : "border-gray-700 text-gray-400 hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {perfil === "defensivo" && (
          <div>
            <label className="block text-xs text-gray-400 mb-1">Receita mínima (R$ bilhões)</label>
            <input
              type="number"
              step="0.5"
              min="0"
              value={receitaMinBi}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                setReceitaMinBi(Number.isNaN(v) ? 0 : v);
              }}
              className="w-32 bg-gray-800 border border-gray-700 rounded px-3 py-1.5 text-sm text-white focus:outline-none focus:border-green-500"
            />
          </div>
        )}

        <div className="flex-1" />
        <span className="text-sm text-gray-500">
          {isLoading
            ? "Carregando..."
            : `${filtradas.length} ${filtradas.length === 1 ? "ação" : "ações"} · ${aprovadas} aprovadas em tudo`}
        </span>
        {filtradas.length > 0 && (
          <button
            onClick={() => exportCSV(filtradas, perfil)}
            className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-white transition-colors"
          >
            <Download className="w-4 h-4" />
            Exportar CSV
          </button>
        )}
      </div>

      {semDemonstrativos && (
        <div className="bg-yellow-950 border border-yellow-800 rounded-lg p-3 text-sm text-yellow-300">
          O cache é de antes desta aba e não tem balanço nem resultado das empresas. Clique em{" "}
          <strong>Atualizar Dados</strong> para buscar.
        </div>
      )}

      {status?.cached_count === 0 && !isRefreshing && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-12 text-center text-gray-500">
          Nenhum dado em cache. Clique em <strong className="text-gray-400">Atualizar Dados</strong> para buscar todas
          as ações da B3 (pode levar alguns minutos).
        </div>
      )}

      {!isLoading && filtradas.length === 0 && (status?.cached_count ?? 0) > 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-8 text-center text-gray-500">
          Nenhuma ação atende todos os critérios
          {perfil === "netnet" ? " (net-nets são raras, ainda mais em mercado em alta)" : ""}. Tente{" "}
          <button onClick={() => setMostrar("falta1")} className="text-green-400 hover:text-green-300">
            mostrar as que falham em 1 critério
          </button>
          .
        </div>
      )}

      {filtradas.length > 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-gray-800">
                <tr>
                  <th className={thClass}>#</th>
                  <th className={thClass}>Ticker</th>
                  <th className={`${thClass} hidden md:table-cell`}>Empresa</th>
                  <th className={thClass}>Critérios</th>
                  {nomesCriterios.map((c) => (
                    <th key={c.id} className={`${thClass} text-center`} title={c.nome}>
                      {rotuloCriterio(c.id, perfil)}
                    </th>
                  ))}
                  <th className={thClass}>Preço</th>
                  {colunas.map((c) => (
                    <th key={c.label} className={thClass}>{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800">
                {filtradas.map((e) => (
                  <Fragment key={e.ticker}>
                    <tr
                      onClick={() => setAberto((a) => (a === e.ticker ? null : e.ticker))}
                      className="hover:bg-gray-800/50 transition-colors cursor-pointer"
                    >
                      <td className={`${tdClass} text-gray-500`}>
                        {aberto === e.ticker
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
                      <td className={tdClass}><CriteriosBadge e={e} /></td>
                      {e.criterios.map((c) => (
                        <td key={c.id} className={`${tdClass} text-center`} title={`${c.nome}: ${c.detalhe}`}>
                          <span className="inline-flex"><StatusIcon status={c.status} /></span>
                        </td>
                      ))}
                      <td className={tdClass}>{formatBRL(e.price)}</td>
                      {colunas.map((c) => (
                        <td key={c.label} className={tdClass}>{c.valor(e)}</td>
                      ))}
                    </tr>
                    {aberto === e.ticker && (
                      <tr>
                        <td colSpan={5 + nomesCriterios.length + colunas.length}>
                          <Detalhe e={e} criterios={e.criterios} />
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
  );
}
