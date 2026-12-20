from datetime import datetime

import pandas as pd

# Janela usada para recorrência e estabilidade dos pagamentos
JANELA_ANOS = 10


def _media_anos(anuais: dict[int, float], anos: list[int]) -> float | None:
    if not anos or any(a not in anuais for a in anos):
        return None
    return round(sum(anuais[a] for a in anos) / len(anos), 2)


def calcular_dividend_yield(
    dividendos: pd.Series,
    fechamentos_anuais: dict[int, float],
    preco_atual: float | None,
    hoje: datetime | None = None,
) -> dict:
    """
    dividendos: valor por ação de cada pagamento (índice = data ex).
    fechamentos_anuais: preço de fechamento do último pregão de cada ano.

    DY de um ano = soma dos proventos do ano / fechamento do ano × 100.
    DY 5A / 10A = média do DY anual dos últimos 5 / 10 anos completos.
    DY médio = média do DY anual de todos os anos completos com cotação.
    DY 12M = proventos dos últimos 12 meses / preço atual × 100.
    """
    hoje = hoje or datetime.now()
    if not isinstance(dividendos.index, pd.DatetimeIndex):
        dividendos = pd.Series(dtype=float, index=pd.DatetimeIndex([]))
    if dividendos.index.tz is not None:
        dividendos = dividendos.tz_localize(None)

    por_ano = dividendos.groupby(dividendos.index.year).sum()

    anuais: dict[int, float] = {}
    for ano, fechamento in fechamentos_anuais.items():
        if ano >= hoje.year or not fechamento or fechamento <= 0:
            continue
        anuais[ano] = round(float(por_ano.get(ano, 0.0)) / fechamento * 100, 2)

    ultimos_12m = dividendos[dividendos.index > pd.Timestamp(hoje) - pd.DateOffset(years=1)]
    dy_12m = None
    if preco_atual and preco_atual > 0:
        dy_12m = round(float(ultimos_12m.sum()) / preco_atual * 100, 2)

    anos_completos = sorted(anuais)
    ultimo = hoje.year - 1

    # Recorrência e estabilidade: últimos 10 anos completos com cotação
    janela = [a for a in anos_completos if a > ultimo - JANELA_ANOS]
    proventos_ano = [float(por_ano.get(a, 0.0)) for a in janela]

    return {
        "dy_12m": dy_12m,
        "dy_5a": _media_anos(anuais, list(range(ultimo - 4, ultimo + 1))),
        "dy_10a": _media_anos(anuais, list(range(ultimo - 9, ultimo + 1))),
        "dy_medio": _media_anos(anuais, anos_completos),
        "anos_historico": len(anos_completos),
        "historico": [{"ano": a, "dy": anuais[a]} for a in anos_completos],
        "anos_com_pagamento": sum(1 for v in proventos_ano if v > 0),
        "anos_analisados": len(janela),
        "recorrencia": calcular_recorrencia(proventos_ano),
        "estabilidade": calcular_estabilidade(proventos_ano),
        "pagamentos_12m": int(len(ultimos_12m[ultimos_12m > 0])),
        "anos_dividendos_seguidos": calcular_anos_seguidos(por_ano, ultimo),
    }


def calcular_anos_seguidos(por_ano: pd.Series, ultimo: int) -> int:
    """Anos completos seguidos com provento, contando para trás a partir do último ano completo."""
    anos = 0
    ano = ultimo
    while float(por_ano.get(ano, 0.0)) > 0:
        anos += 1
        ano -= 1
    return anos


def calcular_recorrencia(proventos_ano: list[float]) -> float | None:
    """% dos anos analisados em que a empresa pagou algum provento."""
    if not proventos_ano:
        return None
    return round(sum(1 for v in proventos_ano if v > 0) / len(proventos_ano) * 100, 2)


def calcular_estabilidade(proventos_ano: list[float]) -> float | None:
    """
    0 a 100, a partir do coeficiente de variação (desvio padrão / média) dos
    proventos por ação de cada ano: 100 × (1 − CV), limitado a [0, 100].
    Usa R$ por ação, e não o DY, para que a oscilação do preço não conte.
    Anos sem pagamento entram como zero e derrubam a nota. Pede 3 anos ou mais.
    """
    if len(proventos_ano) < 3:
        return None
    serie = pd.Series(proventos_ano)
    media = serie.mean()
    if media <= 0:
        return 0.0
    cv = serie.std(ddof=0) / media
    return round(max(0.0, min(100.0, (1 - cv) * 100)), 2)
