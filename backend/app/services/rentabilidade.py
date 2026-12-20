from datetime import datetime

import pandas as pd

ANOS = 5


def calcular_rentabilidade(
    fechamentos: pd.Series,
    hoje: datetime | None = None,
    anos: int = ANOS,
) -> dict:
    """
    fechamentos: preço de fechamento (só ajustado por desdobramentos), índice = data.

    Rentabilidade 5A = quanto o preço subiu em 5 anos: (preço atual / preço de 5 anos atrás − 1) × 100.
    Rentabilidade anual = média anual composta (CAGR) no mesmo período:
    ((preço atual / preço de 5 anos atrás) ^ (1/5) − 1) × 100.
    Não inclui os proventos (só a valorização da cotação).
    """
    vazio = {"rentabilidade_5a": None, "rentabilidade_anual_5a": None}
    hoje = hoje or datetime.now()
    serie = fechamentos.dropna()
    if serie.empty or not isinstance(serie.index, pd.DatetimeIndex):
        return vazio
    if serie.index.tz is not None:
        serie = serie.tz_localize(None)

    inicio = pd.Timestamp(hoje) - pd.DateOffset(years=anos)
    # Último fechamento até a data de 5 anos atrás; sem ele, a ação tem menos de 5 anos de cotação
    anteriores = serie[serie.index <= inicio]
    if anteriores.empty:
        return vazio
    preco_inicio = float(anteriores.iloc[-1])
    preco_atual = float(serie.iloc[-1])
    if preco_inicio <= 0 or preco_atual <= 0:
        return vazio

    razao = preco_atual / preco_inicio
    return {
        "rentabilidade_5a": round((razao - 1) * 100, 2),
        "rentabilidade_anual_5a": round((razao ** (1 / anos) - 1) * 100, 2),
    }
