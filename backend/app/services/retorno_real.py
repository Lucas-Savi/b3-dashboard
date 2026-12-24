"""
Retorno real por empresa: valorização do preço + proventos, descontada a inflação (IPCA) de cada ano.

Para cada ano-calendário completo A (fechamentos só ajustados por desdobramentos, na mesma
base dos proventos do Yahoo):
    valorização A = fechamento de A / fechamento de A−1 − 1
    dividendos A  = proventos pagos (data ex) em A / fechamento de A−1
    total A       = valorização A + dividendos A
    real A        = (1 + total A) / (1 + IPCA A) − 1

No período de N anos (os N últimos anos completos):
    retorno total a.a. = (Π (1 + total A)) ^ (1/N) − 1      (proventos reinvestidos na ação no fim de cada ano)
    valorização a.a.   = (Π (1 + valorização A)) ^ (1/N) − 1
    dividendos a.a.    = retorno total a.a. − valorização a.a. (o quanto os proventos somaram por ano)
    inflação a.a.      = (Π (1 + IPCA A)) ^ (1/N) − 1
    retorno real a.a.  = (1 + retorno total a.a.) / (1 + inflação a.a.) − 1

O retorno real divide em vez de subtrair (fórmula de Fisher): 20% de retorno com 5% de
inflação dá 1,20 / 1,05 − 1 = 14,29% de ganho de poder de compra, e não 15%.
"""

import json
from datetime import datetime

import pandas as pd
from sqlalchemy.orm import Session

from app.models.stock import ScreenerEntry

ANOS_PADRAO = 10
# Com menos anos que isso no período, a ação fica fora do ranking
MIN_ANOS = 3


def calcular_retornos_anuais(
    fechamentos: pd.Series,
    dividendos: pd.Series,
    hoje: datetime | None = None,
) -> list[dict]:
    """
    fechamentos: fechamentos (mensais ou diários) só ajustados por desdobramentos, índice = data.
    dividendos: valor por ação de cada provento, índice = data ex.
    Devolve [{ano, valorizacao, dividendos}] em %, do ano mais antigo ao mais recente,
    só para anos completos com o fechamento do ano anterior.
    """
    hoje = hoje or datetime.now()
    serie = fechamentos.dropna()
    if serie.empty or not isinstance(serie.index, pd.DatetimeIndex):
        return []
    if serie.index.tz is not None:
        serie = serie.tz_localize(None)
    fim_de_ano = serie.groupby(serie.index.year).last()

    if isinstance(dividendos.index, pd.DatetimeIndex) and not dividendos.empty:
        if dividendos.index.tz is not None:
            dividendos = dividendos.tz_localize(None)
        proventos_ano = dividendos.groupby(dividendos.index.year).sum()
    else:
        proventos_ano = pd.Series(dtype=float)

    retornos = []
    for ano, fechamento in fim_de_ano.items():
        ano = int(ano)
        if ano >= hoje.year or (ano - 1) not in fim_de_ano.index:
            continue
        inicio = float(fim_de_ano[ano - 1])
        fim = float(fechamento)
        if inicio <= 0 or fim <= 0:
            continue
        retornos.append({
            "ano": ano,
            "valorizacao": round((fim / inicio - 1) * 100, 4),
            "dividendos": round(float(proventos_ano.get(ano, 0.0)) / inicio * 100, 4),
        })
    return retornos


def _anualizar(fator: float, anos: int) -> float:
    return (fator ** (1 / anos) - 1) * 100 if fator > 0 else -100.0


def resumir(
    retornos: list[dict],
    ipca: dict[int, float],
    anos: int = ANOS_PADRAO,
    ultimo_ano: int | None = None,
) -> dict | None:
    """
    Usa os anos seguidos com dado e IPCA que terminam em `ultimo_ano` (padrão: ano passado),
    até `anos` anos. Devolve None se a ação não tem cotação no último ano ou tem menos de MIN_ANOS.
    """
    ultimo_ano = ultimo_ano or datetime.now().year - 1
    por_ano = {r["ano"]: r for r in retornos}

    periodo: list[dict] = []
    ano = ultimo_ano
    while len(periodo) < anos and ano in por_ano and ano in ipca:
        periodo.append(por_ano[ano])
        ano -= 1
    periodo.reverse()
    if len(periodo) < min(MIN_ANOS, anos):
        return None

    n = len(periodo)
    fator_preco = fator_total = fator_ipca = 1.0
    historico = []
    for r in periodo:
        v = r["valorizacao"] / 100
        d = r["dividendos"] / 100
        i = ipca[r["ano"]] / 100
        fator_preco *= 1 + v
        fator_total *= 1 + v + d
        fator_ipca *= 1 + i
        historico.append({
            "ano": r["ano"],
            "valorizacao": round(v * 100, 2),
            "dividendos": round(d * 100, 2),
            "total": round((v + d) * 100, 2),
            "ipca": round(i * 100, 2),
            "real": round(((1 + v + d) / (1 + i) - 1) * 100, 2),
        })

    total_aa = _anualizar(fator_total, n)
    preco_aa = _anualizar(fator_preco, n)
    inflacao_aa = _anualizar(fator_ipca, n)
    return {
        "anos": n,
        "ano_inicio": periodo[0]["ano"],
        "ano_fim": periodo[-1]["ano"],
        "valorizacao_anual": round(preco_aa, 2),
        "dividendos_anual": round(total_aa - preco_aa, 2),
        "retorno_total_anual": round(total_aa, 2),
        "inflacao_anual": round(inflacao_aa, 2),
        "retorno_real_anual": round(((1 + total_aa / 100) / (1 + inflacao_aa / 100) - 1) * 100, 2),
        "retorno_total_acumulado": round((fator_total - 1) * 100, 2),
        "retorno_real_acumulado": round((fator_total / fator_ipca - 1) * 100, 2),
        "historico": historico,
    }


def ranking_retorno_real(
    db: Session,
    ipca: dict[int, float],
    anos: int = ANOS_PADRAO,
    apenas_graham: bool = False,
    periodo_completo: bool = True,
    real_min: float | None = None,
    dividendos_min: float | None = None,
    ultimo_ano: int | None = None,
) -> list[dict]:
    """Ordena pelo retorno real médio ao ano (maior primeiro); no empate, o maior retorno total."""
    itens = []
    for e in db.query(ScreenerEntry).all():
        if not e.retornos_json:
            continue
        if apenas_graham and not e.aprovado_graham:
            continue
        resumo = resumir(json.loads(e.retornos_json), ipca, anos, ultimo_ano)
        if resumo is None:
            continue
        if periodo_completo and resumo["anos"] < anos:
            continue
        if real_min is not None and resumo["retorno_real_anual"] < real_min:
            continue
        if dividendos_min is not None and resumo["dividendos_anual"] < dividendos_min:
            continue
        itens.append((e, resumo))

    itens.sort(key=lambda t: (-t[1]["retorno_real_anual"], -t[1]["retorno_total_anual"]))
    return [{"entry": e, "posicao": i, **resumo} for i, (e, resumo) in enumerate(itens, start=1)]
