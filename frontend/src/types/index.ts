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

// ---------------------------------------------------------------- Correlação de setores

export type FrequenciaCorrelacao = "diaria" | "semanal" | "mensal";

export interface CorrelacaoStatus {
  running: boolean;
  started_at: string | null;
  finished_at: string | null;
  processed: number;
  total: number;
  errors: number;
  cached_count: number;
  last_updated: string | null;
}

export interface ComposicaoSetor {
  setor: string;
  tickers: string[];
  sem_dado: string[];
  inicio: string | null;
}

export interface CorrelacaoSetor {
  setor: string;
  correlacao: number | null;
  beta: number | null;
  r2: number | null;
  media_quando_sobe: number | null;
  media_quando_cai: number | null;
  media_base_sobe: number | null;
  media_base_cai: number | null;
  mesma_direcao: number | null;
  correlacao_sem_mercado: number | null;
  correlacao_defasada: number | null;
  periodos: number;
  inicio: string;
  fim: string;
}

export interface CorrelacaoResponse {
  base: string;
  frequencia: FrequenciaCorrelacao;
  anos: number | null;
  resultados: CorrelacaoSetor[];
}

export interface MatrizCorrelacao {
  setores: string[];
  valores: (number | null)[][];
}

export interface ParCorrelacao {
  base: string;
  alvo: string;
  frequencia: FrequenciaCorrelacao;
  janela_movel: number;
  beta: number | null;
  alfa: number | null;
  movel: { data: string; correlacao: number | null }[];
  pontos: { data: string; x: number | null; y: number | null }[];
}

// Aba "Retorno real": valorização + proventos − IPCA de cada ano
export interface RetornoRealAno {
  ano: number;
  valorizacao: number;
  dividendos: number;
  total: number;
  ipca: number;
  real: number;
}

export interface RetornoRealEntry {
  posicao: number;
  ticker: string;
  company_name: string | null;
  sector: string | null;
  price: number | null;
  pl: number | null;
  pvpa: number | null;
  aprovado_graham: boolean;
  anos: number;
  ano_inicio: number;
  ano_fim: number;
  valorizacao_anual: number;
  dividendos_anual: number;
  retorno_total_anual: number;
  inflacao_anual: number;
  retorno_real_anual: number;
  retorno_total_acumulado: number;
  retorno_real_acumulado: number;
  historico: RetornoRealAno[];
}

export interface RetornoRealResponse {
  anos: number;
  ultimo_ano: number;
  fonte_inflacao: string;
  com_historico: number;
  inflacao: { ano: number; ipca: number }[];
  itens: RetornoRealEntry[];
}

// null = filtro desligado
export interface RetornoRealFilters {
  anos: number;
  apenas_graham: boolean;
  periodo_completo: boolean;
  real_min: number | null;
  dividendos_min: number | null;
}

// ---------------------------------------------------------------- Setores × governos

export type MedidaGoverno = "real" | "vs_ibov";
export type LadoGoverno = "esquerda" | "direita" | "fora";

export interface GovernoResumo {
  id: string;
  presidente: string;
  mandato: string;
  partido: string;
  inicio: string;
  fim: string;
  espectro: string;
  lado: LadoGoverno;
  inicio_dados: string;
  fim_dados: string;
  anos: number | null;
  parcial: boolean;
  ipca_aa: number | null;
  ibovespa_aa: number | null;
  ibovespa_real_aa: number | null;
  setores_com_dado: number;
}

export interface SetorMandato {
  governo: string;
  retorno_aa: number | null;
  acumulado: number | null;
  acoes: number | null;
  cobertura: number | null;
  posicao: number | null;
}

export interface SetorLado {
  retorno_aa: number | null;
  mandatos: number;
  anos: number | null;
}

export type VereditoGoverno = "melhor na direita" | "melhor na esquerda" | "sem relação clara" | "dados insuficientes";

export interface SetorGoverno {
  setor: string;
  referencia: boolean;
  mandatos: SetorMandato[];
  retorno_aa_total: number | null;
  esquerda: SetorLado;
  direita: SetorLado;
  media_mandatos_esquerda: number | null;
  media_mandatos_direita: number | null;
  diferenca: number | null;
  correlacao_direita: number | null;
  p_valor: number | null;
  veredito: VereditoGoverno;
  pior_mandato: number | null;
  melhor_mandato: number | null;
  mandatos_positivos: number;
  mandatos_com_dado: number;
  antifragil: boolean;
}

export interface GovernosResponse {
  medida: MedidaGoverno;
  fonte_inflacao: string;
  p_significativo: number;
  governos: GovernoResumo[];
  setores: SetorGoverno[];
}

// Aba "Carteira recomendada"
export type EstrategiaCarteira = "rentabilidade" | "risco" | "recorrencia";

export interface CarteiraItem {
  ticker: string;
  peso: number | null;
}

export interface CarteiraAcao {
  ticker: string;
  company_name: string | null;
  setor: string;
  price: number | null;
  pl: number | null;
  aprovado_graham: boolean;
  peso: number;
  dy_esperado: number | null;
  dy_12m: number | null;
  recorrencia: number | null;
  estabilidade: number | null;
  previsibilidade: number | null;
  anos: number;
  retorno_total_anual: number | null;
  retorno_real_anual: number | null;
  valorizacao_anual: number | null;
  volatilidade: number | null;
  pior_ano: number | null;
  historico: CarteiraAcaoAno[];
}

export interface CarteiraAcaoAno {
  ano: number;
  total: number;
  dividendos: number;
  valorizacao: number;
  sem_proventos: boolean;
}

export interface CarteiraProjecao {
  ano: number;
  base: number;
  pessimista: number;
  otimista: number;
  base_real: number;
  pessimista_real: number;
  otimista_real: number;
  inflacao: number | null;
  dividendos: number | null;
  dividendos_real: number | null;
}

export interface CarteiraAno {
  ano: number;
  total: number;
  dividendos: number;
  valorizacao: number;
  ipca: number | null;
  real: number | null;
  cobertura: number;
}

export interface CarteiraResponse {
  estrategia: EstrategiaCarteira | null;
  candidatas: number | null;
  anos: number;
  ultimo_ano: number;
  acoes: CarteiraAcao[];
  nao_encontrados: string[];
  dy_esperado: number | null;
  recorrencia: number | null;
  estabilidade: number | null;
  valor: number | null;
  renda_anual: number | null;
  renda_mensal: number | null;
  correlacao_media: number | null;
  anos_com_dado: number | null;
  ano_inicio: number | null;
  ano_fim: number | null;
  retorno_esperado: number | null;
  valorizacao_anual: number | null;
  inflacao_anual: number | null;
  retorno_real_esperado: number | null;
  volatilidade: number | null;
  faixa_min: number | null;
  faixa_max: number | null;
  pior_ano: number | null;
  melhor_ano: number | null;
  anos_negativos: number | null;
  estabilidade_renda: number | null;
  anos_sem_dividendo: number | null;
  retorno_acumulado: number | null;
  valor_final_historico: number | null;
  historico: CarteiraAno[];
  projecao: CarteiraProjecao[];
  inflacao_esperada_anual: number | null;
  retorno_real_futuro: number | null;
  fonte_inflacao_esperada: string | null;
  monte_carlo: MonteCarlo | null;
}

export interface PercentisAno {
  ano: number;
  p5: number;
  p25: number;
  p50: number;
  p75: number;
  p95: number;
}

export interface TestePassado {
  anos_janela: number;
  janelas: number;
  dentro_90: number;
  dentro_50: number;
  abaixo_p5: number;
  acima_p95: number;
  dentro_90_antigo: number;
  dentro_50_antigo: number;
  abaixo_p5_antigo: number;
  acima_p95_antigo: number;
}

export interface MonteCarlo {
  simulacoes: number;
  bloco_medio: number;
  teste_passado: TestePassado | null;
  anos_historicos: number;
  semente: number;
  percentis: PercentisAno[];
  percentis_real: PercentisAno[];
  caminhos_real: number[][];
  histograma_real: { de: number; ate: number; simulacoes: number }[];
  prob_perda_nominal: number;
  prob_perda_real: number;
  prob_dobrar_real: number;
  prob_queda_30: number;
  queda_maxima_mediana: number;
  queda_maxima_p5: number;
  renda_final_real: Record<string, number>;
}

export interface MontarCarteiraFilters {
  estrategia: EstrategiaCarteira;
  n: number;
  max_por_setor: number;
  recorrencia_min: number | null;
  dy_min: number | null;
  apenas_graham: boolean;
  anos: number;
  valor: number | null;
  horizonte: number;
  inflacao: number | null;
  semente: number;
}

// Aba "Carteira" → "Aportes mensais"
export interface AporteItem {
  ticker: string;
  valor: number | null;
  pct_aporte: number | null;
}

export interface AporteAcao {
  ticker: string;
  company_name: string | null;
  valor_inicial: number;
  pct_aporte: number;
  aporte_mensal: number;
  dy_esperado: number | null;
  anos: number;
}

export interface AporteAno {
  ano: number;
  patrimonio: number;
  patrimonio_real: number;
  aportado: number;
  aportado_real: number;
  aporte_mensal: number;
  renda_mensal: number;
  renda_mensal_real: number;
}

export interface AporteComposicao {
  ticker: string;
  inicial: number;
  aportado: number;
  final: number;
  final_real: number;
  peso_final: number;
  retorno_anual: number;
}

export interface AportesResponse {
  anos: number;
  horizonte: number;
  nao_encontrados: string[];
  acoes: AporteAcao[];
  simulacoes: number | null;
  anos_historicos: number | null;
  base: AporteAno[];
  composicao: AporteComposicao[];
  percentis_real: PercentisAno[];
  prob_abaixo_aportado_real: number | null;
  prob_abaixo_aportado_nominal: number | null;
  prob_dobrar_aportado_real: number | null;
  renda_mensal_final_real: Record<string, number> | null;
  inflacao_esperada_anual: number | null;
  fonte_inflacao_esperada: string | null;
}

export interface AportesRequest {
  itens: AporteItem[];
  aporte_mensal: number;
  corrigir_aporte: boolean;
  anos: number;
  horizonte: number;
  inflacao: number | null;
  semente: number;
}

// ── Aba "Monte Carlo" (ranking de todas as ações) ──────────────────────────
export interface MonteCarloRankingEntry {
  ticker: string;
  company_name: string | null;
  setor: string | null;
  price: number | null;
  pl: number | null;
  aprovado_graham: boolean;
  dy_esperado: number | null;
  recorrencia: number | null;
  previsibilidade: number | null;
  anos: number;
  ano_inicio: number;
  ano_fim: number;
  retorno_historico_anual: number;
  real_historico_anual: number | null;
  volatilidade: number;
  pior_ano: number;
  mediana_real_anual: number;
  p5_real_anual: number;
  p25_real_anual: number;
  p75_real_anual: number;
  p95_real_anual: number;
  mediana_final_real: number;
  prob_ganhar_inflacao: number;
  prob_perda_nominal: number;
  prob_dobrar_real: number;
  prob_queda_30: number;
  queda_maxima_mediana: number;
}

export interface MonteCarloRankingResponse {
  anos: number;
  horizonte: number;
  simulacoes: number;
  semente: number;
  ultimo_ano: number;
  inflacao_esperada_anual: number;
  fonte_inflacao_esperada: string;
  com_historico: number;
  itens: MonteCarloRankingEntry[];
}

export interface MonteCarloRankingParams {
  anos: number;
  horizonte: number;
  inflacao: number | null;
  semente: number;
}

export interface DistribuicaoAporte {
  ticker: string;
  pct_atual: number;
  pct_sugerido: number;
}

export interface OtimizacaoAportesResponse {
  distribuicao: DistribuicaoAporte[];
  nao_encontrados: string[];
  teto: number | null;
  mediana_atual_real: number | null;
  mediana_sugerida_real: number | null;
  prob_abaixo_atual: number | null;
  prob_abaixo_sugerida: number | null;
  simulacoes: number | null;
}

// ── Aba "Swing trade" (Monte Carlo de 1 mês) ──────────────────────────────
export type VolSwing = "recente" | "historica";

export interface SwingStatus {
  running: boolean;
  processed: number;
  total: number;
  errors: number;
  cached_count: number;
  ultima_data: string | null;
  last_updated: string | null;
}

export interface SwingEntry {
  ticker: string;
  company_name: string | null;
  setor: string | null;
  pl: number | null;
  dy_esperado: number | null;
  aprovado_graham: boolean;
  data_base: string;
  data_alvo: string;
  preco_base: number;
  dias_historico: number;
  volume_medio: number;
  retorno_1m: number | null;
  retorno_3m: number | null;
  vol_anual_historica: number;
  vol_anual_recente: number;
  p5: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  p95: number;
  media: number;
  desvio: number;
  prob_alta: number;
  prob_acima_alvo: number;
  prob_abaixo_stop: number;
  prob_tocar_alvo: number;
  prob_tocar_stop: number;
  prob_alvo_antes_stop: number;
  // Com o valor do trade informado (R$)
  valor: number | null;
  lucro_mediano: number | null;
  imposto_mediano: number | null;
  imposto_medio: number | null;
  custos_medios: number | null;
  liquido_mediano: number | null;
  liquido_medio: number | null;
  liquido_p5: number | null;
  liquido_p95: number | null;
  retorno_liquido_mediano: number | null;
  prob_pagar_imposto: number | null;
  prob_lucro_liquido: number | null;
}

export interface SwingParams {
  horizonte: number;
  anos: number;
  vol: VolSwing;
  alvo: number;
  stop: number;
  semente: number;
  data_base: string | null;
}

/** Valor do trade e custos, para lucro, imposto e líquido em R$. */
export interface SwingTrade {
  valor: number | null;
  outras_vendas: number;
  custo_pct: number;
  corretagem: number;
}

export interface SwingRankingResponse extends Omit<SwingParams, "data_base">, SwingTrade {
  simulacoes: number;
  data_base: string | null;
  aliquota_ir: number;
  limite_isencao: number;
  com_historico: number;
  itens: SwingEntry[];
}

export interface SwingPontoFuturo {
  dia: number;
  data: string;
  p5: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  p95: number;
}

export interface SwingDetalhe {
  ticker: string;
  preco_base: number;
  passado: { data: string; preco: number }[];
  futuro: SwingPontoFuturo[];
  caminhos: number[][];
  realizado: { data: string; preco: number }[];
}

/** Uma linha do CSV baixado (retornos em %). */
export interface SwingPrevisao {
  ticker: string;
  data_base: string;
  horizonte: number;
  posicao: number | null;
  preco_base: number | null;
  p5: number;
  p10: number | null;
  p25: number;
  p50: number;
  p75: number;
  p90: number | null;
  p95: number;
  prob_alta: number;
  alvo: number | null;
  stop: number | null;
  prob_tocar_alvo: number | null;
  prob_tocar_stop: number | null;
  valor: number | null;
  outras_vendas: number | null;
  custo_pct: number | null;
  corretagem: number | null;
}

export interface SwingLinhaAvaliada extends SwingPrevisao {
  sem_dado: boolean;
  retorno_real: number | null;
  maximo_real: number | null;
  minimo_real: number | null;
  dias: number | null;
  completo: boolean | null;
  data_fim: string | null;
  percentil_real: number | null;
  faixa: string | null;
  dentro_90: boolean | null;
  dentro_50: boolean | null;
  subiu: boolean | null;
  tocou_alvo: boolean | null;
  tocou_stop: boolean | null;
  lucro_real?: number | null;
  imposto_real?: number | null;
  liquido_real?: number | null;
}

export interface SwingResumo {
  n: number;
  completas: number;
  sem_dado: number;
  dentro_90: number | null;
  dentro_50: number | null;
  acima_mediana: number | null;
  acerto_direcao: number | null;
  prob_alta_media: number | null;
  subiram: number | null;
  brier: number | null;
  brier_moeda: number | null;
  brier_taxa_real: number | null;
  prob_tocar_alvo_media: number | null;
  tocaram_alvo: number | null;
  retorno_medio: number | null;
  retorno_previsto_medio: number | null;
  top: number | null;
  retorno_top: number | null;
  retorno_ibov: number | null;
  correlacao_ranking: number | null;
  meses_top_ganhou_media: number | null;
  calibracao: { faixa: string; n: number; prob_media: number | null; subiram: number }[];
  faixas: { faixa: string; esperado: number; observado: number }[];
}

export interface SwingAvaliacao {
  data_base: string;
  horizonte: number;
  fonte: string;
  resumo: SwingResumo;
  linhas: SwingLinhaAvaliada[];
}

export interface SwingPeriodoTeste {
  data_base: string;
  n: number;
  dentro_90: number | null;
  dentro_50: number | null;
  acerto_direcao: number | null;
  prob_alta_media: number | null;
  subiram: number | null;
  retorno_medio: number | null;
  retorno_top: number | null;
  retorno_ibov: number | null;
  correlacao_ranking: number | null;
}

export interface SwingTeste {
  periodos: SwingPeriodoTeste[];
  geral: SwingResumo;
}

// ---------------------------------------------------------------- Experiências de Graham

export interface ExperienciasStatus {
  running: boolean;
  started_at: string | null;
  finished_at: string | null;
  processed: number;
  total: number;
  errors: number;
  etapa: string | null;
  erro_cvm: string | null;
  cached_count: number;
  empresas_cvm: number;
  last_updated: string | null;
}

export interface ExperienciaAno {
  ano: number;
  n: number;
  retorno: number | null;
  retorno_prazo: number | null;
  percentil_sorteio: number | null;
  acoes: string[];
}

export interface ExperienciaResumo {
  ano_inicio: number;
  ano_fim: number;
  anos: number;
  acoes_media: number | null;
  cagr: number | null;
  cagr_universo: number | null;
  cagr_ibov: number | null;
  cagr_ipca: number | null;
  cagr_real: number | null;
  excesso_universo: number | null;
  pct_anos_bate_universo: number | null;
  pct_anos_bate_ibov: number | null;
  pior_ano: number | null;
  melhor_ano: number | null;
  percentil_sorteio: number | null;
  experiencias: number;
  experiencia_media_anual: number | null;
  experiencia_universo_anual: number | null;
  experiencia_ibov_anual: number | null;
  pct_experiencias_bate_universo: number | null;
}

export interface ExperienciaSelecao {
  ticker: string;
  empresa: string | null;
  setor: string | null;
  aprovado_graham: boolean;
  valor: number | null;
  preco: number | null;
  dy: number | null;
  pl: number | null;
}

export interface ExperienciaCriterio {
  id: string;
  numero: number;
  nome: string;
  livro: string;
  regra: string;
  anos: ExperienciaAno[];
  resumo: ExperienciaResumo | null;
  resumo_comum: ExperienciaResumo | null;
  selecao_atual: ExperienciaSelecao[];
}

export interface ExperienciaMercadoAno {
  ano: number;
  mes: string;
  n_universo: number;
  n_carteira: number;
  universo: number | null;
  universo_prazo: number | null;
  ibov: number | null;
  ibov_prazo: number | null;
  ipca: number | null;
  ipca_prazo: number | null;
}

export interface ExperienciasResponse {
  n: number;
  prazo: number;
  volume_minimo: number;
  semente: number;
  ultimo_mes: string | null;
  mes_selecao_atual: string | null;
  ano_inicio_comum: number | null;
  anos_com_cvm: number[];
  acoes_com_historico: number;
  anos: ExperienciaMercadoAno[];
  criterios: ExperienciaCriterio[];
}

export interface ExperienciasParams {
  n: number;
  prazo: number;
  volume_minimo: number;
}
