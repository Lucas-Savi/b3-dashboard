from typing import Literal

from pydantic import BaseModel, Field


class QuoteResponse(BaseModel):
    ticker: str
    price: float | None
    change_percent: float | None
    volume: int | None
    market_cap: float | None


class FundamentalsResponse(BaseModel):
    ticker: str
    lpa: float | None = Field(None, description="Lucro Por Ação")
    vpa: float | None = Field(None, description="Valor Patrimonial Por Ação")
    pl: float | None = Field(None, description="Preço / Lucro")
    pvpa: float | None = Field(None, description="Preço / Valor Patrimonial")
    liquidez_corrente: float | None = None
    divida_patrimonio: float | None = None


class GrahamResponse(BaseModel):
    ticker: str
    company_name: str | None = None
    price: float | None
    change_percent: float | None = None
    lpa: float | None
    vpa: float | None
    graham_number: float | None = Field(None, description="√(22.5 × LPA × VPA)")
    margem_seguranca: float | None = Field(None, description="(Graham - Preço) / Graham × 100")
    pl: float | None
    pvpa: float | None
    pl_x_pvpa: float | None = Field(None, description="P/L × P/VPA — critério Graham ≤ 22,5")
    liquidez_corrente: float | None
    divida_patrimonio: float | None
    aprovado_graham: bool = Field(False, description="True se atende todos os critérios de Graham")


class DividendYearResponse(BaseModel):
    ano: int
    dy: float


class DividendsResponse(BaseModel):
    ticker: str
    price: float | None = None
    dy_12m: float | None = Field(None, description="Proventos dos últimos 12 meses / preço atual × 100")
    dy_5a: float | None = Field(None, description="Média do DY anual dos últimos 5 anos completos")
    dy_10a: float | None = Field(None, description="Média do DY anual dos últimos 10 anos completos")
    dy_medio: float | None = Field(None, description="Média do DY anual de todo o histórico disponível")
    anos_historico: int = 0
    historico: list[DividendYearResponse] = []
    recorrencia: float | None = Field(None, description="% dos últimos 10 anos completos com provento")
    estabilidade: float | None = Field(None, description="0–100: 100 × (1 − CV dos proventos anuais por ação)")
    anos_com_pagamento: int = 0
    anos_analisados: int = 0
    pagamentos_12m: int = 0
    rentabilidade_5a: float | None = Field(None, description="% de alta do preço nos últimos 5 anos (sem proventos)")
    rentabilidade_anual_5a: float | None = Field(None, description="Média anual composta (CAGR) da alta do preço em 5 anos")


class ScreenerFilters(BaseModel):
    pl_max: float = 15.0
    pvpa_max: float = 1.5
    pl_x_pvpa_max: float = 22.5
    liquidez_corrente_min: float = 2.0
    divida_patrimonio_max: float = 1.0
    apenas_aprovados: bool = False


class ScreenerEntryResponse(BaseModel):
    ticker: str
    company_name: str | None
    sector: str | None
    price: float | None
    lpa: float | None
    vpa: float | None
    pl: float | None
    pvpa: float | None
    pl_x_pvpa: float | None
    graham_number: float | None
    margem_seguranca: float | None
    liquidez_corrente: float | None
    divida_patrimonio: float | None
    dy_12m: float | None = None
    dy_5a: float | None = None
    dy_10a: float | None = None
    dy_medio: float | None = None
    recorrencia: float | None = None
    estabilidade: float | None = None
    anos_com_pagamento: int | None = None
    anos_analisados: int | None = None
    pagamentos_12m: int | None = None
    rentabilidade_5a: float | None = None
    rentabilidade_anual_5a: float | None = None
    aprovado_graham: bool
    updated_at: str | None

    model_config = {"from_attributes": True}


class ScreenerStatusResponse(BaseModel):
    running: bool
    started_at: str | None
    finished_at: str | None
    processed: int
    total: int
    errors: int
    cached_count: int
    last_updated: str | None = None


class DividendRankingEntry(ScreenerEntryResponse):
    posicao: int
    dy_base: float | None = Field(None, description="DY usado no ranking: DY 5A, ou DY 12M se não houver 5 anos")
    nota_dy: float = Field(description="0–100: DY base / 12% (limitado a 100)")
    nota_rentabilidade: float = Field(description="0–100: média anual em 5 anos / 15% (0 se caiu)")
    nota: float = Field(
        description="Média de nota_dy, recorrência, estabilidade e nota_rentabilidade; × 0,7 se o preço caiu em 5 anos"
    )


class CriterioLivro(BaseModel):
    id: str
    nome: str
    regra: str = Field(description="O critério do livro, já adaptado aos dados disponíveis")
    status: Literal["ok", "falha", "sem_dado", "na"]
    detalhe: str = Field(description="Valor da ação para o critério")


class LucroAno(BaseModel):
    ano: int
    lucro: float | None = None
    lpa: float | None = None


class InvestidorInteligenteEntry(BaseModel):
    posicao: int
    ticker: str
    company_name: str | None = None
    sector: str | None = None
    price: float | None = None
    pl: float | None = None
    pvpa: float | None = None
    dy_12m: float | None = None
    receita: float | None = None
    liquidez: float | None = None
    lpa_medio_3a: float | None = None
    pl_medio_3a: float | None = Field(None, description="Preço / LPA médio dos últimos 3 anos")
    crescimento_lpa_anual: float | None = Field(None, description="Taxa anual do LPA, médias suavizadas")
    vpa_tangivel: float | None = None
    ncav_acao: float | None = Field(None, description="(Ativo circulante − passivo total) / ações")
    anos_dividendos_seguidos: int | None = None
    lucros: list[LucroAno] = []
    criterios: list[CriterioLivro]
    atendidos: int
    aplicaveis: int
    aprovado: bool
    updated_at: str | None = None


class CorrelacaoStatusResponse(BaseModel):
    running: bool
    started_at: str | None = None
    finished_at: str | None = None
    processed: int = 0
    total: int = 0
    errors: int = 0
    cached_count: int = 0
    last_updated: str | None = None


class ComposicaoSetor(BaseModel):
    setor: str
    tickers: list[str]
    sem_dado: list[str]
    inicio: str | None = None


class CorrelacaoSetor(BaseModel):
    setor: str
    correlacao: float | None = Field(None, description="Pearson, de −1 a +1")
    beta: float | None = Field(None, description="Quanto o setor anda, em média, quando o base anda 1%")
    r2: float | None = None
    media_quando_sobe: float | None = Field(None, description="Retorno médio (%) do setor quando o base sobe")
    media_quando_cai: float | None = Field(None, description="Retorno médio (%) do setor quando o base cai")
    media_base_sobe: float | None = None
    media_base_cai: float | None = None
    mesma_direcao: float | None = Field(None, description="% dos períodos em que os dois andaram juntos")
    correlacao_sem_mercado: float | None = Field(None, description="Correlação depois de tirar o efeito do Ibovespa")
    correlacao_defasada: float | None = Field(None, description="Base no período t contra o setor em t+1")
    periodos: int
    inicio: str
    fim: str


class CorrelacaoResponse(BaseModel):
    base: str
    frequencia: Literal["diaria", "semanal", "mensal"]
    anos: float | None = None
    resultados: list[CorrelacaoSetor]


class MatrizCorrelacaoResponse(BaseModel):
    setores: list[str]
    valores: list[list[float | None]]


class PontoMovel(BaseModel):
    data: str
    correlacao: float | None


class PontoDispersao(BaseModel):
    data: str
    x: float | None
    y: float | None


class ParCorrelacaoResponse(BaseModel):
    base: str
    alvo: str
    frequencia: str
    janela_movel: int
    beta: float | None = None
    alfa: float | None = None
    movel: list[PontoMovel]
    pontos: list[PontoDispersao]


class RetornoRealAno(BaseModel):
    ano: int
    valorizacao: float = Field(description="% de alta do preço no ano (sem proventos)")
    dividendos: float = Field(description="Proventos pagos no ano / preço no fim do ano anterior, em %")
    total: float = Field(description="valorizacao + dividendos")
    ipca: float = Field(description="IPCA do ano, em %")
    real: float = Field(description="(1 + total) / (1 + IPCA) − 1, em %")


class RetornoRealEntry(BaseModel):
    posicao: int
    ticker: str
    company_name: str | None
    sector: str | None
    price: float | None
    pl: float | None
    pvpa: float | None
    aprovado_graham: bool
    anos: int
    ano_inicio: int
    ano_fim: int
    valorizacao_anual: float = Field(description="Média anual composta da alta do preço, em %")
    dividendos_anual: float = Field(description="Retorno total a.a. − valorização a.a.: o que os proventos somaram por ano")
    retorno_total_anual: float = Field(description="Média anual composta de preço + proventos (reinvestidos), em %")
    inflacao_anual: float = Field(description="Média anual composta do IPCA no mesmo período, em %")
    retorno_real_anual: float = Field(description="(1 + total a.a.) / (1 + inflação a.a.) − 1, em %")
    retorno_total_acumulado: float
    retorno_real_acumulado: float
    historico: list[RetornoRealAno]


class InflacaoAno(BaseModel):
    ano: int
    ipca: float


class RetornoRealResponse(BaseModel):
    anos: int
    ultimo_ano: int
    fonte_inflacao: str
    com_historico: int = Field(description="Ações do cache com retornos anuais (0 = cache de antes desta aba)")
    inflacao: list[InflacaoAno]
    itens: list[RetornoRealEntry]


# ---------------------------------------------------------------- Setores × governos


class GovernoResumo(BaseModel):
    id: str
    presidente: str
    mandato: str
    partido: str
    inicio: str
    fim: str
    espectro: str
    lado: str
    inicio_dados: str
    fim_dados: str
    anos: float | None = None
    parcial: bool = False
    ipca_aa: float | None = None
    ibovespa_aa: float | None = None
    ibovespa_real_aa: float | None = None
    setores_com_dado: int = 0


class SetorMandato(BaseModel):
    governo: str
    retorno_aa: float | None = None
    acumulado: float | None = None
    acoes: float | None = None
    cobertura: float | None = None
    posicao: int | None = None


class SetorLado(BaseModel):
    retorno_aa: float | None = None
    mandatos: int = 0
    anos: float | None = None


class SetorGoverno(BaseModel):
    setor: str
    referencia: bool = False
    mandatos: list[SetorMandato]
    retorno_aa_total: float | None = None
    esquerda: SetorLado
    direita: SetorLado
    media_mandatos_esquerda: float | None = None
    media_mandatos_direita: float | None = None
    diferenca: float | None = None
    correlacao_direita: float | None = None
    p_valor: float | None = None
    veredito: str
    pior_mandato: float | None = None
    melhor_mandato: float | None = None
    mandatos_positivos: int = 0
    mandatos_com_dado: int = 0
    antifragil: bool = False


class GovernosResponse(BaseModel):
    medida: str
    fonte_inflacao: str
    p_significativo: float
    governos: list[GovernoResumo]
    setores: list[SetorGoverno]


# ---------------------------------------------------------------- Carteira recomendada


class CarteiraItem(BaseModel):
    ticker: str
    peso: float | None = Field(None, description="Peso em %; vazio = divide igualmente o que falta para 100%")


class CarteiraRequest(BaseModel):
    itens: list[CarteiraItem]
    anos: int = Field(10, ge=3, le=30, description="30 = todo o histórico (desde 2000)")
    valor: float | None = Field(None, gt=0, description="Valor a investir em R$, para estimar a renda")
    horizonte: int = Field(10, ge=1, le=40, description="Anos da projeção")
    inflacao: float | None = Field(None, ge=-5, le=50, description="IPCA esperado fixo (% a.a.); vazio = Focus")
    semente: int = Field(0, ge=0, description="Semente das simulações de Monte Carlo")


class CarteiraAcao(BaseModel):
    ticker: str
    company_name: str | None
    setor: str
    price: float | None
    pl: float | None
    aprovado_graham: bool
    peso: float = Field(description="% da carteira")
    dy_esperado: float | None = Field(None, description="DY 5A, ou DY 12M sem 5 anos de histórico")
    dy_12m: float | None
    recorrencia: float | None
    estabilidade: float | None
    previsibilidade: float | None = Field(None, description="Média de recorrência e estabilidade")
    anos: int
    retorno_total_anual: float | None
    retorno_real_anual: float | None
    valorizacao_anual: float | None
    volatilidade: float | None = Field(None, description="Desvio padrão dos retornos anuais, em %")
    pior_ano: float | None
    historico: list["CarteiraAcaoAno"] = []


class CarteiraAcaoAno(BaseModel):
    ano: int
    total: float = Field(description="Valorização + dividendos no ano, em %")
    dividendos: float
    valorizacao: float
    sem_proventos: bool = Field(description="Antes do primeiro provento registrado no Yahoo: fora das contas")


class CarteiraProjecao(BaseModel):
    ano: int = Field(description="Anos a partir de hoje (0 = hoje)")
    base: float = Field(description="Multiplicador do valor investido no cenário mediano")
    pessimista: float = Field(description="Percentil 10%")
    otimista: float = Field(description="Percentil 90%")
    base_real: float = Field(description="Cenário mediano descontada a inflação esperada (em reais de hoje)")
    pessimista_real: float
    otimista_real: float
    inflacao: float | None = Field(None, description="IPCA esperado do ano, em %")
    dividendos: float | None = Field(None, description="Dividendos do ano, como múltiplo do valor investido")
    dividendos_real: float | None = Field(None, description="Dividendos do ano em reais de hoje")


class PercentisAno(BaseModel):
    ano: int
    p5: float
    p25: float
    p50: float
    p75: float
    p95: float


class FaixaHistograma(BaseModel):
    de: float
    ate: float
    simulacoes: int


class TestePassado(BaseModel):
    anos_janela: int = Field(description="Tamanho de cada janela testada, em anos")
    janelas: int
    dentro_90: int = Field(description="Janelas em que o resultado real caiu entre os 5% piores e os 5% melhores")
    dentro_50: int
    abaixo_p5: int
    acima_p95: int
    dentro_90_antigo: int = Field(description="O mesmo, com o modelo antigo (anos soltos, média tida como certa)")
    dentro_50_antigo: int
    abaixo_p5_antigo: int
    acima_p95_antigo: int


class MonteCarlo(BaseModel):
    simulacoes: int
    bloco_medio: int = Field(3, description="Tamanho médio, em anos, dos trechos de anos seguidos sorteados")
    teste_passado: TestePassado | None = None
    anos_historicos: int = Field(description="Anos reais da carteira usados no sorteio")
    semente: int
    percentis: list[PercentisAno] = Field(description="Patrimônio nominal, múltiplo do valor investido")
    percentis_real: list[PercentisAno] = Field(description="Patrimônio em reais de hoje")
    caminhos_real: list[list[float]] = Field(description="Alguns futuros sorteados, em reais de hoje")
    histograma_real: list[FaixaHistograma]
    prob_perda_nominal: float
    prob_perda_real: float
    prob_dobrar_real: float
    prob_queda_30: float = Field(description="% das simulações com queda de 30% ou mais do pico em algum momento")
    queda_maxima_mediana: float
    queda_maxima_p5: float
    renda_final_real: dict[str, float] = Field(description="Dividendos do último ano (p10, p50, p90), em reais de hoje")


class CarteiraAno(BaseModel):
    ano: int
    total: float
    dividendos: float
    valorizacao: float
    ipca: float | None
    real: float | None
    cobertura: float = Field(description="% do peso da carteira com cotação no ano")


class CarteiraResponse(BaseModel):
    estrategia: str | None = None
    candidatas: int | None = None
    anos: int
    ultimo_ano: int
    acoes: list[CarteiraAcao]
    nao_encontrados: list[str] = []
    dy_esperado: float | None = None
    recorrencia: float | None = None
    estabilidade: float | None = None
    valor: float | None = None
    renda_anual: float | None = None
    renda_mensal: float | None = None
    correlacao_media: float | None = None
    anos_com_dado: int | None = None
    ano_inicio: int | None = None
    ano_fim: int | None = None
    retorno_esperado: float | None = Field(None, description="Média anual composta do retorno total da carteira")
    valorizacao_anual: float | None = None
    inflacao_anual: float | None = None
    retorno_real_esperado: float | None = None
    volatilidade: float | None = None
    faixa_min: float | None = None
    faixa_max: float | None = None
    pior_ano: float | None = None
    melhor_ano: float | None = None
    anos_negativos: int | None = None
    estabilidade_renda: float | None = Field(None, description="100 × (1 − CV dos dividendos anuais da carteira)")
    anos_sem_dividendo: int | None = None
    retorno_acumulado: float | None = None
    valor_final_historico: float | None = None
    historico: list[CarteiraAno] = []
    projecao: list[CarteiraProjecao] = []
    inflacao_esperada_anual: float | None = Field(None, description="Média anual composta do IPCA esperado no horizonte")
    retorno_real_futuro: float | None = Field(
        None, description="(1 + rentabilidade esperada) / (1 + inflação esperada) − 1, em %"
    )
    fonte_inflacao_esperada: str | None = None
    monte_carlo: MonteCarlo | None = None


# ---------------------------------------------------------------- Aportes mensais


class AporteItem(BaseModel):
    ticker: str
    valor: float | None = Field(None, ge=0, description="Valor já investido na ação, em R$")
    pct_aporte: float | None = Field(None, ge=0, description="% do aporte mensal; vazio = divide o que falta para 100%")


class AportesRequest(BaseModel):
    itens: list[AporteItem]
    aporte_mensal: float = Field(gt=0, description="Aporte de cada mês, em R$")
    corrigir_aporte: bool = Field(True, description="Aumentar o aporte a cada ano pelo IPCA esperado")
    anos: int = Field(10, ge=3, le=30)
    horizonte: int = Field(10, ge=1, le=40)
    inflacao: float | None = Field(None, ge=-5, le=50)
    semente: int = Field(0, ge=0)


class AporteAcao(BaseModel):
    ticker: str
    company_name: str | None
    valor_inicial: float
    pct_aporte: float
    aporte_mensal: float = Field(description="Parte do primeiro aporte que vai para a ação, em R$")
    dy_esperado: float | None
    anos: int = Field(description="Anos com dado no período")


class AporteAno(BaseModel):
    ano: int
    patrimonio: float
    patrimonio_real: float
    aportado: float = Field(description="Valor inicial + aportes até o ano (nominal)")
    aportado_real: float
    aporte_mensal: float = Field(description="Aporte de cada mês a partir deste ponto (corrigido pela inflação)")
    renda_mensal: float = Field(description="Dividendos por mês no ano seguinte (DY esperado)")
    renda_mensal_real: float


class AporteComposicao(BaseModel):
    ticker: str
    inicial: float
    aportado: float
    final: float
    final_real: float
    peso_final: float
    retorno_anual: float = Field(description="Média anual composta usada no cenário base, em %")


class AportesResponse(BaseModel):
    anos: int
    horizonte: int
    nao_encontrados: list[str] = []
    acoes: list[AporteAcao] = []
    simulacoes: int | None = None
    anos_historicos: int | None = None
    base: list[AporteAno] = []
    composicao: list[AporteComposicao] = []
    percentis_real: list[PercentisAno] = []
    prob_abaixo_aportado_real: float | None = None
    prob_abaixo_aportado_nominal: float | None = None
    prob_dobrar_aportado_real: float | None = None
    renda_mensal_final_real: dict[str, float] | None = None
    inflacao_esperada_anual: float | None = None
    fonte_inflacao_esperada: str | None = None


# ── Aba "Monte Carlo" (ranking de todas as ações) ──────────────────────────
class MonteCarloRankingEntry(BaseModel):
    ticker: str
    company_name: str | None = None
    setor: str | None = None
    price: float | None = None
    pl: float | None = None
    aprovado_graham: bool = False
    dy_esperado: float | None = None
    recorrencia: float | None = None
    previsibilidade: float | None = None
    anos: int
    ano_inicio: int
    ano_fim: int
    retorno_historico_anual: float
    real_historico_anual: float | None = None
    volatilidade: float
    pior_ano: float
    mediana_real_anual: float
    p5_real_anual: float
    p25_real_anual: float
    p75_real_anual: float
    p95_real_anual: float
    mediana_final_real: float
    prob_ganhar_inflacao: float
    prob_perda_nominal: float
    prob_dobrar_real: float
    prob_queda_30: float
    queda_maxima_mediana: float


class MonteCarloRankingResponse(BaseModel):
    anos: int
    horizonte: int
    simulacoes: int
    semente: int
    ultimo_ano: int
    inflacao_esperada_anual: float
    fonte_inflacao_esperada: str
    com_historico: int
    itens: list[MonteCarloRankingEntry]


class DistribuicaoAporte(BaseModel):
    ticker: str
    pct_atual: float
    pct_sugerido: float


class OtimizacaoAportesResponse(BaseModel):
    distribuicao: list[DistribuicaoAporte] = []
    nao_encontrados: list[str] = []
    teto: float | None = Field(None, description="Máximo do aporte por ação, em %")
    mediana_atual_real: float | None = Field(None, description="Patrimônio final mediano (reais de hoje) com os % atuais")
    mediana_sugerida_real: float | None = None
    prob_abaixo_atual: float | None = None
    prob_abaixo_sugerida: float | None = None
    simulacoes: int | None = None


# ── Aba "Swing trade" (Monte Carlo de 1 mês) ───────────────────────────────


class SwingStatusResponse(BaseModel):
    running: bool
    started_at: str | None = None
    finished_at: str | None = None
    processed: int = 0
    total: int = 0
    errors: int = 0
    cached_count: int = 0
    ultima_data: str | None = None
    last_updated: str | None = None


class SwingEntry(BaseModel):
    ticker: str
    company_name: str | None = None
    setor: str | None = None
    pl: float | None = None
    dy_esperado: float | None = None
    aprovado_graham: bool = False
    data_base: str
    data_alvo: str
    preco_base: float
    dias_historico: int
    volume_medio: float
    retorno_1m: float | None = None
    retorno_3m: float | None = None
    vol_anual_historica: float
    vol_anual_recente: float
    p5: float
    p10: float
    p25: float
    p50: float
    p75: float
    p90: float
    p95: float
    media: float
    desvio: float
    prob_alta: float
    prob_acima_alvo: float
    prob_abaixo_stop: float
    prob_tocar_alvo: float
    prob_tocar_stop: float
    prob_alvo_antes_stop: float
    # Com o valor do trade informado (R$)
    valor: float | None = None
    lucro_mediano: float | None = None
    imposto_mediano: float | None = None
    imposto_medio: float | None = None
    custos_medios: float | None = None
    liquido_mediano: float | None = None
    liquido_medio: float | None = None
    liquido_p5: float | None = None
    liquido_p95: float | None = None
    retorno_liquido_mediano: float | None = None
    prob_pagar_imposto: float | None = None
    prob_lucro_liquido: float | None = None


class SwingRankingResponse(BaseModel):
    horizonte: int
    anos: float
    vol: Literal["recente", "historica"]
    alvo: float
    stop: float
    semente: int
    simulacoes: int
    data_base: str | None = None
    valor: float | None = None
    outras_vendas: float = 0
    custo_pct: float = 0.03
    corretagem: float = 0
    aliquota_ir: float
    limite_isencao: float
    com_historico: int
    itens: list[SwingEntry]


class SwingPontoPreco(BaseModel):
    data: str
    preco: float


class SwingPontoFuturo(BaseModel):
    dia: int
    data: str
    p5: float
    p10: float
    p25: float
    p50: float
    p75: float
    p90: float
    p95: float


class SwingDetalheResponse(BaseModel):
    ticker: str
    preco_base: float
    passado: list[SwingPontoPreco]
    futuro: list[SwingPontoFuturo]
    caminhos: list[list[float]]
    realizado: list[SwingPontoPreco]


class SwingPrevisao(BaseModel):
    """Uma linha do CSV baixado na aba (retornos em %)."""

    ticker: str
    data_base: str
    horizonte: int = Field(ge=1, le=260)
    posicao: int | None = None
    preco_base: float | None = None
    p5: float
    p10: float | None = None
    p25: float
    p50: float
    p75: float
    p90: float | None = None
    p95: float
    prob_alta: float
    alvo: float | None = None
    stop: float | None = None
    prob_tocar_alvo: float | None = None
    prob_tocar_stop: float | None = None
    valor: float | None = None
    outras_vendas: float | None = None
    custo_pct: float | None = None
    corretagem: float | None = None


class SwingAvaliarRequest(BaseModel):
    previsoes: list[SwingPrevisao] = Field(min_length=1, max_length=3000)
    top: int = Field(20, ge=1, le=200)


class SwingLinhaAvaliada(SwingPrevisao):
    sem_dado: bool
    retorno_real: float | None = None
    maximo_real: float | None = None
    minimo_real: float | None = None
    dias: int | None = None
    completo: bool | None = None
    data_fim: str | None = None
    percentil_real: float | None = None
    faixa: str | None = None
    dentro_90: bool | None = None
    dentro_50: bool | None = None
    subiu: bool | None = None
    tocou_alvo: bool | None = None
    tocou_stop: bool | None = None
    lucro_real: float | None = None
    imposto_real: float | None = None
    liquido_real: float | None = None


class SwingCalibracao(BaseModel):
    faixa: str
    n: int
    prob_media: float | None = None
    subiram: float


class SwingFaixa(BaseModel):
    faixa: str
    esperado: float
    observado: float


class SwingResumo(BaseModel):
    n: int
    completas: int = 0
    sem_dado: int = 0
    dentro_90: float | None = None
    dentro_50: float | None = None
    acima_mediana: float | None = None
    acerto_direcao: float | None = None
    prob_alta_media: float | None = None
    subiram: float | None = None
    brier: float | None = None
    brier_moeda: float | None = None
    brier_taxa_real: float | None = None
    prob_tocar_alvo_media: float | None = None
    tocaram_alvo: float | None = None
    retorno_medio: float | None = None
    retorno_previsto_medio: float | None = None
    top: int | None = None
    retorno_top: float | None = None
    retorno_ibov: float | None = None
    correlacao_ranking: float | None = None
    meses_top_ganhou_media: int | None = None
    calibracao: list[SwingCalibracao] = []
    faixas: list[SwingFaixa] = []


class SwingAvaliacaoResponse(BaseModel):
    data_base: str
    horizonte: int
    fonte: str
    resumo: SwingResumo
    linhas: list[SwingLinhaAvaliada]


class SwingPeriodoTeste(BaseModel):
    data_base: str
    n: int
    dentro_90: float | None = None
    dentro_50: float | None = None
    acerto_direcao: float | None = None
    prob_alta_media: float | None = None
    subiram: float | None = None
    retorno_medio: float | None = None
    retorno_top: float | None = None
    retorno_ibov: float | None = None
    correlacao_ranking: float | None = None


class SwingTesteResponse(BaseModel):
    periodos: list[SwingPeriodoTeste]
    geral: SwingResumo


# ---------------------------------------------------------------- Experiências de Graham


class ExperienciasStatusResponse(BaseModel):
    running: bool
    started_at: str | None = None
    finished_at: str | None = None
    processed: int = 0
    total: int = 0
    errors: int = 0
    etapa: str | None = None
    erro_cvm: str | None = None
    cached_count: int = 0
    empresas_cvm: int = 0
    last_updated: str | None = None


class ExperienciaAno(BaseModel):
    ano: int
    n: int = Field(description="Ações na carteira")
    retorno: float | None = Field(description="Retorno total em 1 ano (%), de junho a junho")
    retorno_prazo: float | None = Field(None, description="Retorno total no prazo da experiência (%)")
    percentil_sorteio: float | None = Field(None, description="% das carteiras sorteadas que ficaram abaixo")
    acoes: list[str]


class ExperienciaResumo(BaseModel):
    ano_inicio: int
    ano_fim: int
    anos: int
    acoes_media: float | None = None
    cagr: float | None = Field(None, description="Média anual composta, carteira remontada todo junho (%)")
    cagr_universo: float | None = None
    cagr_ibov: float | None = None
    cagr_ipca: float | None = None
    cagr_real: float | None = None
    excesso_universo: float | None = None
    pct_anos_bate_universo: float | None = None
    pct_anos_bate_ibov: float | None = None
    pior_ano: float | None = None
    melhor_ano: float | None = None
    percentil_sorteio: float | None = None
    experiencias: int = 0
    experiencia_media_anual: float | None = None
    experiencia_universo_anual: float | None = None
    experiencia_ibov_anual: float | None = None
    pct_experiencias_bate_universo: float | None = None


class ExperienciaSelecao(BaseModel):
    ticker: str
    empresa: str | None = None
    setor: str | None = None
    aprovado_graham: bool = False
    valor: float | None = Field(None, description="Valor do indicador do critério")
    preco: float | None = None
    dy: float | None = None
    pl: float | None = None


class ExperienciaCriterio(BaseModel):
    id: str
    numero: int
    nome: str
    livro: str
    regra: str
    anos: list[ExperienciaAno]
    resumo: ExperienciaResumo | None = None
    resumo_comum: ExperienciaResumo | None = None
    selecao_atual: list[ExperienciaSelecao] = []


class ExperienciaMercadoAno(BaseModel):
    ano: int
    mes: str
    n_universo: int
    n_carteira: int = Field(description="Ações por carteira no ano (n, ou 1/3 do universo se for menor)")
    universo: float | None = None
    universo_prazo: float | None = None
    ibov: float | None = None
    ibov_prazo: float | None = None
    ipca: float | None = None
    ipca_prazo: float | None = None


class ExperienciasResponse(BaseModel):
    n: int
    prazo: int
    volume_minimo: float
    semente: int
    ultimo_mes: str | None = None
    mes_selecao_atual: str | None = None
    ano_inicio_comum: int | None = None
    anos_com_cvm: list[int] = []
    acoes_com_historico: int = 0
    anos: list[ExperienciaMercadoAno]
    criterios: list[ExperienciaCriterio]
