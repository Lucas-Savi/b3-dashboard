import type {
  AportesRequest,
  AportesResponse,
  OtimizacaoAportesResponse,
  CarteiraItem,
  CarteiraResponse,
  MontarCarteiraFilters,
  MonteCarloRankingParams,
  MonteCarloRankingResponse,
  ComposicaoSetor,
  CorrelacaoResponse,
  CorrelacaoStatus,
  FrequenciaCorrelacao,
  GovernosResponse,
  LadoGoverno,
  MedidaGoverno,
  MatrizCorrelacao,
  ParCorrelacao,
  DividendRankingEntry,
  DividendRankingFilters,
  DividendsResponse,
  ExperienciasParams,
  ExperienciasResponse,
  ExperienciasStatus,
  FundamentalsResponse,
  GrahamResponse,
  HistoryPoint,
  InvestidorInteligenteEntry,
  PerfilGraham,
  QuoteResponse,
  RetornoRealFilters,
  RetornoRealResponse,
  ScreenerEntry,
  ScreenerFilters,
  ScreenerStatus,
  SwingAvaliacao,
  SwingDetalhe,
  SwingParams,
  SwingPrevisao,
  SwingRankingResponse,
  SwingStatus,
  SwingTeste,
  SwingTrade,
} from "../types";

const BASE = "/api";

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw new Error(`Erro ${res.status}: ${await res.text()}`);
  return res.json();
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Erro ${res.status}: ${await res.text()}`);
  return res.json();
}

export const api = {
  getQuote: (ticker: string) =>
    get<QuoteResponse>(`/quotes/${ticker}`),

  getFundamentals: (ticker: string) =>
    get<FundamentalsResponse>(`/fundamentals/${ticker}`),

  getHistory: (ticker: string, period = "1y") =>
    get<HistoryPoint[]>(`/fundamentals/${ticker}/history?period=${period}`),

  getDividends: (ticker: string) =>
    get<DividendsResponse>(`/fundamentals/${ticker}/dividends`),

  getGraham: (ticker: string) =>
    get<GrahamResponse>(`/graham/${ticker}`),

  listTickers: () =>
    get<string[]>("/quotes/"),

  getScreener: (filters: Partial<ScreenerFilters> = {}) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== null && value !== undefined) params.set(key, String(value));
    }
    return get<ScreenerEntry[]>(`/screener/?${params.toString()}`);
  },

  getDividendRanking: (filters: DividendRankingFilters) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== null && value !== undefined) params.set(key, String(value));
    }
    return get<DividendRankingEntry[]>(`/ranking/dividendos?${params.toString()}`);
  },

  getRetornoReal: (filters: RetornoRealFilters) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== null && value !== undefined) params.set(key, String(value));
    }
    return get<RetornoRealResponse>(`/ranking/retorno-real?${params.toString()}`);
  },

  getInvestidorInteligente: (perfil: PerfilGraham, receitaMin: number) =>
    get<InvestidorInteligenteEntry[]>(
      `/investidor-inteligente/?perfil=${perfil}&receita_min=${receitaMin}`,
    ),

  getScreenerStatus: () =>
    get<ScreenerStatus>("/screener/status"),

  triggerScreenerRefresh: () =>
    fetch("/api/screener/refresh", { method: "POST" }).then((r) => r.json()),

  getCorrelacaoStatus: () =>
    get<CorrelacaoStatus>("/correlacao/status"),

  triggerCorrelacaoRefresh: () =>
    fetch("/api/correlacao/refresh", { method: "POST" }).then((r) => r.json()),

  getSetores: () =>
    get<ComposicaoSetor[]>("/correlacao/setores"),

  getCorrelacao: (base: string, frequencia: FrequenciaCorrelacao, anos: number | null) =>
    get<CorrelacaoResponse>(`/correlacao/?${paramsCorrelacao({ base, frequencia, anos })}`),

  getMatrizCorrelacao: (frequencia: FrequenciaCorrelacao, anos: number | null) =>
    get<MatrizCorrelacao>(`/correlacao/matriz?${paramsCorrelacao({ frequencia, anos })}`),

  getParCorrelacao: (base: string, alvo: string, frequencia: FrequenciaCorrelacao, anos: number | null) =>
    get<ParCorrelacao>(`/correlacao/par?${paramsCorrelacao({ base, alvo, frequencia, anos })}`),

  analisarCarteira: (
    itens: CarteiraItem[],
    anos: number,
    valor: number | null,
    horizonte: number,
    inflacao: number | null,
    semente: number,
  ) => post<CarteiraResponse>("/carteira/analisar", { itens, anos, valor, horizonte, inflacao, semente }),

  getMonteCarloRanking: (p: MonteCarloRankingParams) => {
    const params = new URLSearchParams({ anos: String(p.anos), horizonte: String(p.horizonte), semente: String(p.semente) });
    if (p.inflacao !== null) params.set("inflacao", String(p.inflacao));
    return get<MonteCarloRankingResponse>(`/monte-carlo/ranking?${params.toString()}`);
  },

  simularAportes: (req: AportesRequest) => post<AportesResponse>("/carteira/aportes", req),
  otimizarAportes: (req: AportesRequest) => post<OtimizacaoAportesResponse>("/carteira/aportes/otimizar", req),

  montarCarteira: (filters: MontarCarteiraFilters) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== null && value !== undefined) params.set(key, String(value));
    }
    return get<CarteiraResponse>(`/carteira/montar?${params.toString()}`);
  },

  getSwingStatus: () => get<SwingStatus>("/swing-trade/status"),
  refreshSwing: () => post<{ message: string }>("/swing-trade/refresh", {}),
  getSwingRanking: (p: SwingParams, t: SwingTrade) =>
    get<SwingRankingResponse>(`/swing-trade/ranking?${paramsCorrelacao({ ...p, ...t })}`),
  getSwingDetalhe: (ticker: string, p: SwingParams) =>
    get<SwingDetalhe>(`/swing-trade/acao/${encodeURIComponent(ticker)}?${paramsSwing(p)}`),
  avaliarSwing: (previsoes: SwingPrevisao[], top: number) =>
    post<SwingAvaliacao>("/swing-trade/avaliar", { previsoes, top }),
  getSwingTeste: (p: SwingParams & { volume_minimo: number; top: number }) => {
    const { data_base: _base, semente: _semente, ...resto } = p;
    return get<SwingTeste>(`/swing-trade/teste-passado?${paramsCorrelacao(resto)}`);
  },

  getExperienciasStatus: () => get<ExperienciasStatus>("/experiencias/status"),
  refreshExperiencias: () => post<{ message: string }>("/experiencias/refresh", {}),
  getExperiencias: (p: ExperienciasParams) => get<ExperienciasResponse>(`/experiencias/?${paramsCorrelacao({ ...p })}`),

  // lados: só os mandatos com classificação trocada, ex.: { temer: "fora" }
  getGovernos: (medida: MedidaGoverno, lados: Record<string, LadoGoverno>) => {
    const trocas = Object.entries(lados).map(([id, lado]) => `${id}:${lado}`).join(",");
    return get<GovernosResponse>(`/governos/?${paramsCorrelacao({ medida, lados: trocas || null })}`);
  },
};

function paramsSwing(p: SwingParams): string {
  return paramsCorrelacao({ ...p });
}

function paramsCorrelacao(valores: Record<string, string | number | null>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(valores)) {
    if (value !== null) params.set(key, String(value));
  }
  return params.toString();
}
