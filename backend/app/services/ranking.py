from sqlalchemy.orm import Session

from app.models.stock import ScreenerEntry

# DY a partir do qual a nota de DY é 100
DY_TETO = 12.0
# Média anual (CAGR) em 5 anos a partir da qual a nota de rentabilidade é 100
RENTABILIDADE_TETO = 15.0
# Quem caiu nos últimos 5 anos tem a nota final multiplicada por este fator
FATOR_QUEDA_5A = 0.7


def dy_base(e: ScreenerEntry) -> float | None:
    """DY médio de 5 anos; se a ação não tem 5 anos de histórico, o DY 12M."""
    return e.dy_5a if e.dy_5a is not None else e.dy_12m


def nota_dy(dy: float | None) -> float:
    if dy is None or dy <= 0:
        return 0.0
    return round(min(dy / DY_TETO, 1.0) * 100, 2)


def nota_rentabilidade(rentabilidade_anual: float | None) -> float:
    """0 se o preço caiu (ou sem 5 anos de cotação); 100 a partir de 15% a.a."""
    if rentabilidade_anual is None or rentabilidade_anual <= 0:
        return 0.0
    return round(min(rentabilidade_anual / RENTABILIDADE_TETO, 1.0) * 100, 2)


def nota_final(e: ScreenerEntry) -> float:
    """
    Média simples de quatro notas de 0 a 100: DY (DY base / 12%), recorrência,
    estabilidade e rentabilidade em 5 anos (média anual / 15%). Dado ausente vale 0.
    Se o preço caiu nos últimos 5 anos, a média é multiplicada por 0,7.
    """
    partes = [
        nota_dy(dy_base(e)),
        e.recorrencia or 0.0,
        e.estabilidade or 0.0,
        nota_rentabilidade(e.rentabilidade_anual_5a),
    ]
    nota = sum(partes) / len(partes)
    if e.rentabilidade_5a is not None and e.rentabilidade_5a < 0:
        nota *= FATOR_QUEDA_5A
    return round(nota, 2)


def ranking_dividendos(
    db: Session,
    apenas_graham: bool = True,
    pl_max: float | None = None,
    dy_min: float | None = None,
    recorrencia_min: float | None = None,
    rentabilidade_5a_min: float | None = None,
    rentabilidade_anual_min: float | None = None,
) -> list[dict]:
    """
    Ordena pela nota (maior primeiro) e, no empate, pelo menor P/L.
    Só entram ações que pagaram algum provento no período analisado.
    """
    rows: list[ScreenerEntry] = db.query(ScreenerEntry).all()
    selecionadas = []
    for r in rows:
        if not r.anos_com_pagamento and not r.dy_12m:
            continue
        if apenas_graham and not r.aprovado_graham:
            continue
        if pl_max is not None and (r.pl is None or r.pl <= 0 or r.pl > pl_max):
            continue
        base = dy_base(r)
        if dy_min is not None and (base is None or base < dy_min):
            continue
        if recorrencia_min is not None and (r.recorrencia is None or r.recorrencia < recorrencia_min):
            continue
        if rentabilidade_5a_min is not None and (
            r.rentabilidade_5a is None or r.rentabilidade_5a < rentabilidade_5a_min
        ):
            continue
        if rentabilidade_anual_min is not None and (
            r.rentabilidade_anual_5a is None or r.rentabilidade_anual_5a < rentabilidade_anual_min
        ):
            continue
        selecionadas.append((r, base, nota_dy(base), nota_rentabilidade(r.rentabilidade_anual_5a), nota_final(r)))

    selecionadas.sort(key=lambda t: (-t[4], t[0].pl if t[0].pl and t[0].pl > 0 else float("inf")))
    return [
        {"entry": r, "posicao": i, "dy_base": base, "nota_dy": nd, "nota_rentabilidade": nr, "nota": n}
        for i, (r, base, nd, nr, n) in enumerate(selecionadas, start=1)
    ]
