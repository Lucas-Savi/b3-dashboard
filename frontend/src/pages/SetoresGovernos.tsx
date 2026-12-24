import { AlertTriangle, Info, Landmark, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { useCorrelacaoStatus, useGovernos, useRefreshCorrelacao } from "../hooks/useCorrelacao";
import { formatNumber, formatPercent } from "../lib/formatters";
import type { GovernoResumo, LadoGoverno, MedidaGoverno, SetorGoverno, VereditoGoverno } from "../types";

const MEDIDAS: { id: MedidaGoverno; label: string; descricao: string }[] = [
  { id: "real", label: "Retorno real", descricao: "acima da inflação (IPCA)" },
  { id: "vs_ibov", label: "Contra o Ibovespa", descricao: "acima ou abaixo da bolsa" },
];

const LADOS: { id: LadoGoverno; label: string }[] = [
  { id: "esquerda", label: "Esquerda" },
  { id: "direita", label: "Direita" },
  { id: "fora", label: "Fora da conta" },
];

const COR_LADO: Record<LadoGoverno, string> = {
  esquerda: "border-red-500/70 text-red-300",
  direita: "border-blue-500/70 text-blue-300",
  fora: "border-gray-600 text-gray-400",
};

const FAIXA_LADO: Record<LadoGoverno, string> = {
  esquerda: "bg-red-500",
  direita: "bg-blue-500",
  fora: "bg-gray-600",
};

type Ordem = "antifragil" | "total" | "diferenca" | "p_valor" | `mandato:${number}`;

// Escala divergente para o mapa de calor: verde = ganhou, vermelho = perdeu, saturando em ±30% a.a.
function corCelula(valor: number | null): string {
  if (valor === null) return "transparent";
  const t = Math.min(Math.abs(valor) / 30, 1);
  const alvo = valor >= 0 ? [22, 163, 74] : [220, 38, 38];
  const base = [31, 41, 55];
  const [r, g, b] = base.map((n, i) => Math.round(n + (alvo[i] - n) * t));
  return `rgb(${r}, ${g}, ${b})`;
}

function sinal(valor: number | null, casas = 1): string {
  if (valor === null) return "—";
  return `${valor > 0 ? "+" : ""}${formatPercent(valor, casas)}`;
}

function corTexto(valor: number | null): string {
  if (valor === null || Math.abs(valor) < 0.05) return "text-gray-400";
  return valor > 0 ? "text-green-400" : "text-red-400";
}

function dataBR(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

const ESTILO_VEREDITO: Record<VereditoGoverno, string> = {
  "melhor na direita": "bg-blue-900/50 text-blue-300 border-blue-800",
  "melhor na esquerda": "bg-red-900/50 text-red-300 border-red-800",
  "sem relação clara": "bg-gray-800 text-gray-300 border-gray-700",
  "dados insuficientes": "bg-gray-900 text-gray-500 border-gray-800",
};

function valorOrdem(s: SetorGoverno, ordem: Ordem): number {
  if (ordem.startsWith("mandato:")) {
    const i = Number(ordem.split(":")[1]);
    return s.mandatos[i]?.retorno_aa ?? -Infinity;
  }
  switch (ordem) {
    case "antifragil":
      // Quem ganhou em todos os mandatos vem primeiro; depois, o pior mandato menos ruim
      return (s.antifragil ? 1e6 : 0) + (s.pior_mandato ?? -1e5);
    case "total":
      return s.retorno_aa_total ?? -Infinity;
    case "diferenca":
      return Math.abs(s.diferenca ?? 0);
    case "p_valor":
      return -(s.p_valor ?? 2);
    default:
      return 0;
  }
}

function MelhoresDoMandato({
  governo,
  indice,
  setores,
}: {
  governo: GovernoResumo;
  indice: number;
  setores: SetorGoverno[];
}) {
  const ordem = setores
    .filter((s) => !s.referencia && s.mandatos[indice]?.retorno_aa !== null)
    .sort((a, b) => (b.mandatos[indice].retorno_aa ?? 0) - (a.mandatos[indice].retorno_aa ?? 0));
  const melhores = ordem.slice(0, 3);
  const piores = ordem.slice(-2).reverse();
  return (
    <div className={`bg-gray-900 border-t-2 ${COR_LADO[governo.lado]} border-x border-b border-x-gray-800 border-b-gray-800 rounded-lg p-3 text-xs`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-white">{governo.mandato}</span>
        <span className="text-gray-500">{governo.partido}</span>
      </div>
      <p className="text-gray-500">
        {governo.inicio_dados.slice(0, 4)}–{governo.fim_dados.slice(0, 4)} · {governo.espectro}
        {governo.parcial ? " · parcial" : ""}
      </p>
      <p className="text-gray-400 mt-1">
        Ibovespa real <span className={corTexto(governo.ibovespa_real_aa)}>{sinal(governo.ibovespa_real_aa)}</span> a.a.
        · IPCA {formatPercent(governo.ipca_aa, 1)}
      </p>
      <ol className="mt-2 space-y-0.5">
        {melhores.map((s) => (
          <li key={s.setor} className="flex justify-between gap-2">
            <span className="text-gray-300 truncate">{s.setor}</span>
            <span className={`tabular-nums ${corTexto(s.mandatos[indice].retorno_aa)}`}>
              {sinal(s.mandatos[indice].retorno_aa)}
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-1 pt-1 border-t border-gray-800 space-y-0.5">
        {piores.map((s) => (
          <div key={s.setor} className="flex justify-between gap-2">
            <span className="text-gray-500 truncate">{s.setor}</span>
            <span className={`tabular-nums ${corTexto(s.mandatos[indice].retorno_aa)}`}>
              {sinal(s.mandatos[indice].retorno_aa)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function SetoresGovernos() {
  const { data: status } = useCorrelacaoStatus();
  const refresh = useRefreshCorrelacao();
  const atualizado = status && status.cached_count > 0 && !status.running ? status.last_updated : null;

  const [medida, setMedida] = useState<MedidaGoverno>("real");
  const [trocas, setTrocas] = useState<Record<string, LadoGoverno>>({});
  const [ordem, setOrdem] = useState<Ordem>("antifragil");
  const { data, isLoading, error } = useGovernos(medida, trocas, atualizado);

  const governos = data?.governos ?? [];
  const setores = useMemo(() => {
    const lista = [...(data?.setores ?? [])];
    return lista.sort((a, b) => {
      if (a.referencia !== b.referencia) return a.referencia ? 1 : -1;
      return valorOrdem(b, ordem) - valorOrdem(a, ordem);
    });
  }, [data, ordem]);

  const testados = setores.filter((s) => !s.referencia && s.p_valor !== null);
  const pLimite = data?.p_significativo ?? 0.1;
  const esperadosPorAcaso = testados.length * pLimite;
  const antifrageis = setores.filter((s) => s.antifragil && !s.referencia);
  const naDireita = setores.filter((s) => s.veredito === "melhor na direita" && !s.referencia);
  const naEsquerda = setores.filter((s) => s.veredito === "melhor na esquerda" && !s.referencia);
  const semRelacao = testados.filter((s) => s.veredito === "sem relação clara");
  const textoMedida = medida === "real" ? "acima do IPCA" : "acima do Ibovespa";

  const isRefreshing = status?.running || refresh.isPending;
  const lastUpdated = status?.last_updated ? new Date(status.last_updated + "Z").toLocaleString("pt-BR") : null;

  // Mandar uma troca igual ao padrão não muda nada; "Voltar ao padrão" limpa todas
  function trocarLado(id: string, lado: LadoGoverno) {
    setTrocas((atual) => ({ ...atual, [id]: lado }));
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <Landmark className="w-6 h-6 text-green-400" />
            <h1 className="text-2xl font-bold text-white">Setores × governos</h1>
          </div>
          <p className="text-sm text-gray-500 mt-1 max-w-3xl">
            Retorno de cada setor em cada mandato presidencial desde 2000, com proventos e descontada a inflação.
            Mostra quais setores foram melhor com governos de esquerda ou de direita, e quais ganharam com qualquer um.
            {lastUpdated && ` Histórico atualizado em ${lastUpdated}.`}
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

      {status && status.cached_count === 0 && !status.running && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-4 text-sm text-gray-300">
          Clique em <strong>Atualizar Dados</strong> para baixar o histórico diário das ações dos setores (o mesmo da aba
          Setores, cerca de 30 segundos).
        </div>
      )}

      <div className="flex flex-wrap items-end gap-6">
        <div className="text-sm text-gray-400">
          <span className="block mb-1">Medir</span>
          <div className="flex rounded-lg border border-gray-700 overflow-hidden">
            {MEDIDAS.map((m) => (
              <button
                key={m.id}
                onClick={() => setMedida(m.id)}
                title={m.descricao}
                className={`px-3 py-2 text-sm transition-colors ${
                  medida === m.id ? "bg-green-700 text-white" : "bg-gray-800 text-gray-300 hover:bg-gray-700"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <label className="text-sm text-gray-400">
          <span className="block mb-1">Ordenar por</span>
          <select
            value={ordem}
            onChange={(e) => setOrdem(e.target.value as Ordem)}
            className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-green-500"
          >
            <option value="antifragil">Antifragilidade (pior mandato)</option>
            <option value="total">Retorno em todo o período</option>
            <option value="diferenca">Maior diferença entre os lados</option>
            <option value="p_valor">Relação mais forte com um lado</option>
            {governos.map((g, i) => (
              <option key={g.id} value={`mandato:${i}`}>
                Melhor em {g.mandato}
              </option>
            ))}
          </select>
        </label>
      </div>

      {governos.length > 0 && (
        <div className="bg-gray-900/60 border border-gray-800 rounded-lg p-3">
          <p className="text-sm text-gray-300 mb-2">
            Classificação dos mandatos <span className="text-gray-500">(mude para testar outra leitura)</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {governos.map((g) => (
              <label key={g.id} className={`flex items-center gap-2 border rounded-lg px-2 py-1 text-xs ${COR_LADO[g.lado]}`}>
                <span className="font-medium">{g.mandato}</span>
                <span className="text-gray-500">{g.partido}</span>
                <select
                  value={g.lado}
                  onChange={(e) => trocarLado(g.id, e.target.value as LadoGoverno)}
                  className="bg-gray-800 border border-gray-700 rounded px-1 py-0.5 text-xs text-white"
                >
                  {LADOS.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {Object.keys(trocas).length > 0 && (
              <button onClick={() => setTrocas({})} className="text-xs text-green-400 hover:underline px-2">
                Voltar ao padrão
              </button>
            )}
          </div>
          <p className="text-xs text-gray-500 mt-2">
            Padrão: PT = esquerda; FHC (PSDB) e Temer (MDB) = centro-direita, contados como direita; Bolsonaro = direita.
            Dilma 2 vai até o afastamento em 12/05/2016, quando Temer assume.
          </p>
        </div>
      )}

      {error && <p className="text-sm text-red-400">{(error as Error).message}</p>}
      {isLoading && (
        <p className="text-sm text-gray-500 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Calculando...
        </p>
      )}

      {data && (
        <>
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
            <div className="bg-gray-900 border border-gray-800 rounded-lg p-3">
              <div className="flex items-center gap-2 text-green-400 font-medium">
                <ShieldCheck className="w-4 h-4" /> Antifrágeis ({antifrageis.length})
              </div>
              <p className="text-xs text-gray-500 mt-1">
                {textoMedida} em todos os mandatos (mín. 5) e sem relação clara com o lado.
              </p>
              <p className="text-gray-200 mt-2">{antifrageis.map((s) => s.setor).join(", ") || "Nenhum setor."}</p>
            </div>
            <div className="bg-gray-900 border border-gray-800 rounded-lg p-3">
              <p className="text-red-300 font-medium">Melhor na esquerda ({naEsquerda.length})</p>
              <p className="text-xs text-gray-500 mt-1">p-valor abaixo de {formatNumber(pLimite)}.</p>
              <p className="text-gray-200 mt-2">{naEsquerda.map((s) => s.setor).join(", ") || "Nenhum setor."}</p>
            </div>
            <div className="bg-gray-900 border border-gray-800 rounded-lg p-3">
              <p className="text-blue-300 font-medium">Melhor na direita ({naDireita.length})</p>
              <p className="text-xs text-gray-500 mt-1">p-valor abaixo de {formatNumber(pLimite)}.</p>
              <p className="text-gray-200 mt-2">{naDireita.map((s) => s.setor).join(", ") || "Nenhum setor."}</p>
            </div>
            <div className="bg-gray-900 border border-gray-800 rounded-lg p-3">
              <p className="text-gray-300 font-medium">Sem relação clara ({semRelacao.length})</p>
              <p className="text-xs text-gray-500 mt-1">
                de {testados.length} setores testados. Só por acaso, uns {formatNumber(esperadosPorAcaso, 1)} deles
                apareceriam como “melhor” num dos lados.
              </p>
            </div>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">Melhores e piores em cada mandato</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {governos.map((g, i) => (
                <MelhoresDoMandato key={g.id} governo={g} indice={i} setores={setores} />
              ))}
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-gray-800">
            <table className="w-full text-sm">
              <thead className="bg-gray-900 text-xs text-gray-400">
                <tr>
                  <th className="text-left px-3 py-2 font-medium sticky left-0 bg-gray-900">Setor</th>
                  {governos.map((g) => (
                    <th key={g.id} className="px-2 py-2 font-medium text-center min-w-[72px]">
                      <div className={`h-1 rounded-full mb-1 ${FAIXA_LADO[g.lado]}`} />
                      <div className="text-gray-200">{g.mandato}</div>
                      <div className="text-gray-500 font-normal">
                        {g.inicio_dados.slice(2, 4)}–{g.fim_dados.slice(2, 4)}
                      </div>
                    </th>
                  ))}
                  <th className="px-2 py-2 font-medium text-right text-red-300">Esquerda a.a.</th>
                  <th className="px-2 py-2 font-medium text-right text-blue-300">Direita a.a.</th>
                  <th className="px-2 py-2 font-medium text-right" title="Média dos mandatos de direita − média dos de esquerda">
                    Dif. por mandato
                  </th>
                  <th className="px-2 py-2 font-medium text-right" title="+1 = sempre melhor na direita; −1 = sempre melhor na esquerda">
                    Correlação c/ direita
                  </th>
                  <th className="px-2 py-2 font-medium text-right">p-valor</th>
                  <th className="px-2 py-2 font-medium text-left">Leitura</th>
                  <th className="px-2 py-2 font-medium text-right">Pior mandato</th>
                  <th className="px-2 py-2 font-medium text-right" title={`Mandatos ${textoMedida}`}>
                    Positivos
                  </th>
                </tr>
              </thead>
              <tbody>
                {setores.map((s) => (
                  <tr key={s.setor} className={`border-t border-gray-800 ${s.referencia ? "bg-gray-900/80" : ""}`}>
                    <td className="px-3 py-1.5 sticky left-0 bg-gray-950 whitespace-nowrap">
                      <span className={s.referencia ? "text-gray-400 italic" : "text-gray-200"}>{s.setor}</span>
                      {s.antifragil && <ShieldCheck className="inline w-3.5 h-3.5 ml-1 text-green-400" />}
                    </td>
                    {s.mandatos.map((m, i) => (
                      <td
                        key={m.governo}
                        className="px-2 py-1.5 text-center tabular-nums text-white"
                        style={{ backgroundColor: corCelula(m.retorno_aa) }}
                        title={
                          m.retorno_aa === null
                            ? "Sem cotação em pelo menos metade do mandato"
                            : `${governos[i]?.mandato}: ${sinal(m.retorno_aa, 2)} a.a., ${sinal(m.acumulado, 1)} no mandato` +
                              (m.posicao ? ` · ${m.posicao}º de ${governos[i]?.setores_com_dado} setores` : "") +
                              (m.acoes !== null ? ` · ${formatNumber(m.acoes, 1)} ações em média` : "")
                        }
                      >
                        {m.retorno_aa === null ? <span className="text-gray-700">—</span> : formatNumber(m.retorno_aa, 1)}
                      </td>
                    ))}
                    <td className={`px-2 py-1.5 text-right tabular-nums ${corTexto(s.esquerda.retorno_aa)}`}>
                      {sinal(s.esquerda.retorno_aa)}
                    </td>
                    <td className={`px-2 py-1.5 text-right tabular-nums ${corTexto(s.direita.retorno_aa)}`}>
                      {sinal(s.direita.retorno_aa)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-gray-300">{sinal(s.diferenca)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-gray-300">
                      {s.correlacao_direita === null ? "—" : formatNumber(s.correlacao_direita)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-gray-300">
                      {s.p_valor === null ? "—" : formatNumber(s.p_valor, 3)}
                    </td>
                    <td className="px-2 py-1.5">
                      <span className={`text-xs border rounded px-1.5 py-0.5 whitespace-nowrap ${ESTILO_VEREDITO[s.veredito]}`}>
                        {s.veredito}
                      </span>
                    </td>
                    <td className={`px-2 py-1.5 text-right tabular-nums ${corTexto(s.pior_mandato)}`}>
                      {sinal(s.pior_mandato)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-gray-300">
                      {s.mandatos_positivos}/{s.mandatos_com_dado}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid lg:grid-cols-2 gap-3 text-xs text-gray-500">
            <div className="flex gap-2 bg-gray-900/60 border border-gray-800 rounded-lg p-3">
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p>
                  <strong className="text-gray-300">Células</strong>: retorno médio ao ano no mandato,{" "}
                  {medida === "real"
                    ? "com proventos, descontado o IPCA (Fisher: divide em vez de subtrair)"
                    : "comparado com o Ibovespa: (1 + setor) / (1 + Ibovespa) − 1, o que cancela a inflação"}
                  . Passe o mouse para ver o acumulado, a posição e quantas ações formam o setor.
                </p>
                <p>
                  <strong className="text-gray-300">Esquerda / Direita a.a.</strong>: todos os mandatos de cada lado
                  encadeados. <strong className="text-gray-300">Dif. por mandato</strong>: média simples dos mandatos de
                  direita menos a dos de esquerda.
                </p>
                <p>
                  <strong className="text-gray-300">p-valor</strong>: das formas de sortear os rótulos esquerda/direita
                  entre os mandatos, quantas dão uma diferença tão grande quanto a real. Abaixo de {formatNumber(pLimite)}{" "}
                  vira “melhor na direita/esquerda”. Com só {governos.filter((g) => g.lado !== "fora").length} mandatos,
                  nenhum resultado é muito forte.
                </p>
                <p>Inflação: {data.fonte_inflacao}.</p>
              </div>
            </div>
            <div className="flex gap-2 bg-yellow-950/30 border border-yellow-900/50 rounded-lg p-3">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-yellow-600" />
              <div className="space-y-1">
                <p>
                  <strong className="text-gray-300">Associação, não causa.</strong> Os mandatos coincidem com outros
                  ciclos: o boom das commodities (Lula 1 e 2), a queda delas e a recessão de 2015-16 (Dilma), a pandemia
                  (Bolsonaro), juros altos ou baixos. Mineração e siderurgia “gostarem da direita”, por exemplo, pode ser
                  só o preço do minério.
                </p>
                <p>
                  <strong className="text-gray-300">Viés de sobrevivência.</strong> Só entram empresas listadas hoje: as
                  que quebraram ou fecharam o capital não têm cotação no Yahoo. Isso infla os retornos antigos,
                  principalmente nos setores com poucas ações no começo (veja o número de ações no mouse).
                </p>
                <p>
                  Setores são média simples das ações; o Ibovespa pondera por tamanho. Um setor só aparece num mandato se
                  tem cotação em pelo menos metade dele. Período: {governos[0] ? dataBR(governos[0].inicio_dados) : ""} a{" "}
                  {governos.length ? dataBR(governos[governos.length - 1].fim_dados) : ""}.
                </p>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
