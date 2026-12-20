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
