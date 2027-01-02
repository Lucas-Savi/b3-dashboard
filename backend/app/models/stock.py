from datetime import datetime

from sqlalchemy import Boolean, DateTime, Float, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class QuoteCache(Base):
    __tablename__ = "quote_cache"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ticker: Mapped[str] = mapped_column(String(10), unique=True, index=True)
    price: Mapped[float | None] = mapped_column(Float)
    change_percent: Mapped[float | None] = mapped_column(Float)
    volume: Mapped[int | None] = mapped_column(Integer)
    market_cap: Mapped[float | None] = mapped_column(Float)
    raw_json: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class FundamentalsCache(Base):
    __tablename__ = "fundamentals_cache"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ticker: Mapped[str] = mapped_column(String(10), unique=True, index=True)
    lpa: Mapped[float | None] = mapped_column(Float)           # Lucro Por Ação
    vpa: Mapped[float | None] = mapped_column(Float)           # Valor Patrimonial Por Ação
    pl: Mapped[float | None] = mapped_column(Float)            # P/L
    pvpa: Mapped[float | None] = mapped_column(Float)          # P/VPA
    liquidez_corrente: Mapped[float | None] = mapped_column(Float)
    divida_patrimonio: Mapped[float | None] = mapped_column(Float)
    raw_json: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class ScreenerEntry(Base):
    __tablename__ = "screener_entry"

    ticker: Mapped[str] = mapped_column(String(10), primary_key=True, index=True)
    company_name: Mapped[str | None] = mapped_column(String(200))
    sector: Mapped[str | None] = mapped_column(String(100))
    price: Mapped[float | None] = mapped_column(Float)
    lpa: Mapped[float | None] = mapped_column(Float)
    vpa: Mapped[float | None] = mapped_column(Float)
    pl: Mapped[float | None] = mapped_column(Float)
    pvpa: Mapped[float | None] = mapped_column(Float)
    pl_x_pvpa: Mapped[float | None] = mapped_column(Float)
    graham_number: Mapped[float | None] = mapped_column(Float)
    margem_seguranca: Mapped[float | None] = mapped_column(Float)
    liquidez_corrente: Mapped[float | None] = mapped_column(Float)
    divida_patrimonio: Mapped[float | None] = mapped_column(Float)
    dy_12m: Mapped[float | None] = mapped_column(Float)
    dy_5a: Mapped[float | None] = mapped_column(Float)
    dy_10a: Mapped[float | None] = mapped_column(Float)
    dy_medio: Mapped[float | None] = mapped_column(Float)
    recorrencia: Mapped[float | None] = mapped_column(Float)       # % de anos com provento (últimos 10)
    estabilidade: Mapped[float | None] = mapped_column(Float)      # 0–100, 100 × (1 − CV dos proventos anuais)
    anos_com_pagamento: Mapped[int | None] = mapped_column(Integer)
    anos_analisados: Mapped[int | None] = mapped_column(Integer)
    pagamentos_12m: Mapped[int | None] = mapped_column(Integer)
    rentabilidade_5a: Mapped[float | None] = mapped_column(Float)        # % de alta do preço em 5 anos
    rentabilidade_anual_5a: Mapped[float | None] = mapped_column(Float)  # média anual composta (CAGR) em 5 anos
    aprovado_graham: Mapped[bool] = mapped_column(Boolean, default=False)
    # Dados para a aba "O Investidor Inteligente" (balanço e DRE anuais do Yahoo, em R$)
    anos_dividendos_seguidos: Mapped[int | None] = mapped_column(Integer)  # anos completos seguidos com provento
    receita: Mapped[float | None] = mapped_column(Float)
    ativo_total: Mapped[float | None] = mapped_column(Float)
    ativo_circulante: Mapped[float | None] = mapped_column(Float)
    passivo_circulante: Mapped[float | None] = mapped_column(Float)
    passivo_total: Mapped[float | None] = mapped_column(Float)
    divida_longo_prazo: Mapped[float | None] = mapped_column(Float)
    patrimonio_liquido: Mapped[float | None] = mapped_column(Float)
    patrimonio_tangivel: Mapped[float | None] = mapped_column(Float)
    acoes: Mapped[float | None] = mapped_column(Float)
    lucros_json: Mapped[str | None] = mapped_column(Text)  # [{ano, lucro, lpa}] do mais antigo ao mais recente
    # Aba "Retorno real": [{ano, valorizacao, dividendos}] em %, por ano-calendário completo
    retornos_json: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class HistoricoPreco(Base):
    """Fechamentos diários ajustados (Yahoo, desde o início) para a aba "Correlação de setores"."""

    __tablename__ = "historico_preco"

    ticker: Mapped[str] = mapped_column(String(20), primary_key=True, index=True)
    fechamentos_json: Mapped[str | None] = mapped_column(Text)  # {"AAAA-MM-DD": fechamento}
    inicio: Mapped[str | None] = mapped_column(String(10))
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class InflacaoCache(Base):
    """IPCA baixado do Banco Central: anual ("ipca", aba "Retorno real") e mensal ("ipca_mensal",
    aba "Setores × governos")."""

    __tablename__ = "inflacao_cache"

    indice: Mapped[str] = mapped_column(String(20), primary_key=True)
    anuais_json: Mapped[str | None] = mapped_column(Text)  # {"AAAA": IPCA %} ou {"AAAA-MM": IPCA %}
    fonte: Mapped[str | None] = mapped_column(String(100))
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class HistoricoDiario(Base):
    """Fechamentos ajustados e volumes diários dos últimos anos (Yahoo) de todas as ações do
    screener, para a aba "Swing trade" (Monte Carlo de 1 mês)."""

    __tablename__ = "historico_diario"

    ticker: Mapped[str] = mapped_column(String(20), primary_key=True, index=True)
    dados_json: Mapped[str | None] = mapped_column(Text)  # {"datas": [...], "fechamentos": [...], "volumes": [...]}
    inicio: Mapped[str | None] = mapped_column(String(10))
    fim: Mapped[str | None] = mapped_column(String(10))
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class HistoricoMensal(Base):
    """Histórico mensal desde 2000 (Yahoo) de todas as ações do screener, para a aba "Experiências
    de Graham": fechamento só com desdobramentos, fechamento ajustado por proventos, maior
    fechamento do mês, volume financeiro médio por dia, proventos e desdobramentos do mês."""

    __tablename__ = "historico_mensal"

    ticker: Mapped[str] = mapped_column(String(20), primary_key=True, index=True)
    dados_json: Mapped[str | None] = mapped_column(Text)  # {"meses": [...], "f": [...], "a": [...], ...}
    inicio: Mapped[str | None] = mapped_column(String(7))
    fim: Mapped[str | None] = mapped_column(String(7))
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class CvmDemonstrativo(Base):
    """Números anuais de uma empresa tirados das DFPs da CVM (dados.cvm.gov.br), em R$."""

    __tablename__ = "cvm_demonstrativo"

    cnpj: Mapped[str] = mapped_column(String(14), primary_key=True)
    ano: Mapped[int] = mapped_column(Integer, primary_key=True)
    nome: Mapped[str | None] = mapped_column(String(200))
    dados_json: Mapped[str | None] = mapped_column(Text)  # {receita, lucro, ativo_circulante, ...}


class CvmTicker(Base):
    """Código de negociação → CNPJ da empresa (formulário cadastral FCA da CVM)."""

    __tablename__ = "cvm_ticker"

    codigo: Mapped[str] = mapped_column(String(12), primary_key=True)
    cnpj: Mapped[str] = mapped_column(String(14), index=True)
    nome: Mapped[str | None] = mapped_column(String(200))


class CvmArquivo(Base):
    """Arquivos anuais da CVM já processados (para não baixar de novo os anos fechados)."""

    __tablename__ = "cvm_arquivo"

    nome: Mapped[str] = mapped_column(String(60), primary_key=True)
    linhas: Mapped[int | None] = mapped_column(Integer)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
