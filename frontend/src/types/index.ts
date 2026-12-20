export interface QuoteResponse {
  ticker: string;
  price: number | null;
  change_percent: number | null;
  volume: number | null;
  market_cap: number | null;
}

export interface FundamentalsResponse {
  ticker: string;
  lpa: number | null;
  vpa: number | null;
  pl: number | null;
  pvpa: number | null;
  liquidez_corrente: number | null;
  divida_patrimonio: number | null;
}

export interface GrahamResponse {
  ticker: string;
  company_name: string | null;
  price: number | null;
  change_percent: number | null;
  lpa: number | null;
  vpa: number | null;
  graham_number: number | null;
  margem_seguranca: number | null;
  pl: number | null;
  pvpa: number | null;
  pl_x_pvpa: number | null;
  liquidez_corrente: number | null;
  divida_patrimonio: number | null;
  aprovado_graham: boolean;
}

export interface HistoryPoint {
  date: string;
  close: number;
  volume: number;
}

export interface DividendYear {
  ano: number;
  dy: number;
}

export interface DividendsResponse {
  ticker: string;
  price: number | null;
  dy_12m: number | null;
  dy_5a: number | null;
  dy_10a: number | null;
  dy_medio: number | null;
  anos_historico: number;
  historico: DividendYear[];
  recorrencia: number | null;
  estabilidade: number | null;
  anos_com_pagamento: number;
  anos_analisados: number;
  pagamentos_12m: number;
  rentabilidade_5a: number | null;
  rentabilidade_anual_5a: number | null;
}

export interface ScreenerEntry {
  ticker: string;
  company_name: string | null;
  sector: string | null;
  price: number | null;
  lpa: number | null;
  vpa: number | null;
  pl: number | null;
  pvpa: number | null;
  pl_x_pvpa: number | null;
  graham_number: number | null;
  margem_seguranca: number | null;
  liquidez_corrente: number | null;
  divida_patrimonio: number | null;
  dy_12m: number | null;
  dy_5a: number | null;
  dy_10a: number | null;
  dy_medio: number | null;
  recorrencia: number | null;
  estabilidade: number | null;
  anos_com_pagamento: number | null;
  anos_analisados: number | null;
  pagamentos_12m: number | null;
  rentabilidade_5a: number | null;
  rentabilidade_anual_5a: number | null;
  aprovado_graham: boolean;
  updated_at: string | null;
}

export interface DividendRankingEntry extends ScreenerEntry {
  posicao: number;
  dy_base: number | null;
  nota_dy: number;
  nota_rentabilidade: number;
  nota: number;
}

// null = filtro desligado
export interface DividendRankingFilters {
  apenas_graham: boolean;
  pl_max: number | null;
  dy_min: number | null;
  recorrencia_min: number | null;
  rentabilidade_5a_min: number | null;
  rentabilidade_anual_min: number | null;
}

export interface ScreenerStatus {
  running: boolean;
  started_at: string | null;
  finished_at: string | null;
  processed: number;
  total: number;
  errors: number;
  cached_count: number;
  last_updated: string | null;
}

// null = filtro desligado
export interface ScreenerFilters {
  pl_max: number | null;
  pvpa_max: number | null;
  pl_x_pvpa_max: number | null;
  liquidez_min: number | null;
  divida_max: number | null;
  margem_min: number | null;
  apenas_aprovados: boolean;
}

// Aba "O Investidor Inteligente"
export type PerfilGraham = "defensivo" | "empreendedor" | "netnet";
export type StatusCriterio = "ok" | "falha" | "sem_dado" | "na";

export interface CriterioLivro {
  id: string;
  nome: string;
  regra: string;
  status: StatusCriterio;
  detalhe: string;
}

export interface LucroAno {
  ano: number;
  lucro: number | null;
  lpa: number | null;
}

export interface InvestidorInteligenteEntry {
  posicao: number;
  ticker: string;
  company_name: string | null;
  sector: string | null;
  price: number | null;
  pl: number | null;
  pvpa: number | null;
  dy_12m: number | null;
  receita: number | null;
  liquidez: number | null;
  lpa_medio_3a: number | null;
  pl_medio_3a: number | null;
  crescimento_lpa_anual: number | null;
  vpa_tangivel: number | null;
  ncav_acao: number | null;
  anos_dividendos_seguidos: number | null;
  lucros: LucroAno[];
  criterios: CriterioLivro[];
  atendidos: number;
  aplicaveis: number;
  aprovado: boolean;
  updated_at: string | null;
}
