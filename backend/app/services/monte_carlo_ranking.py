"""
Ranking por Monte Carlo (aba "Monte Carlo"): simula o futuro de cada ação sozinha e compara.

Para cada ação do cache do screener com retornos anuais (`retornos_json`), usa o mesmo método da
aba Carteira (`services/monte_carlo.py`): bootstrap em blocos dos anos reais da ação (valorização +
proventos reinvestidos, anos antes do primeiro provento no Yahoo ficam fora) e incerteza da média.
Os valores finais são divididos pelo IPCA esperado (Focus, ou a inflação informada na tela).

Por ação, no fim do horizonte (R$ 1 investido hoje):
    mediana real a.a.   = mediana do valor final real ^ (1 / horizonte) − 1
    cenário ruim (p5)   = percentil 5% do valor final real, em % a.a. (1 em 20 futuros fica abaixo)
    p25 / p75 / p95     = idem nos outros percentis
    chance de ganhar da inflação = % dos futuros com valor final real > 1
    chance de dobrar    = % com valor final real ≥ 2
    chance de queda ≥ 30% do pico (nominal) e queda máxima mediana

O ranking em si (quais colunas ordenam) é feito na tela. Cada ação tem sua própria semente
(semente da tela + ticker), então o resultado de uma não muda quando outra entra ou sai.
Resultados guardados em memória até o cache do screener mudar.
"""

import zlib
from datetime import datetime

import numpy as np
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.stock import ScreenerEntry
from app.services import monte_carlo
from app.services.carteira import _janela, _por_ano, previsibilidade, setor_de
from app.services.ranking import dy_base

SIMULACOES = 10000  # por ação; ~0,01 s cada (400 ações ≈ 3 s, depois fica em memória)
MIN_ANOS = 5
_cache: dict[tuple, list[dict]] = {}


def _pct(v: float) -> float:
    return round(float(v) * 100, 2)


def _aa(fator: np.ndarray | float, anos: int) -> np.ndarray | float:
    """Fator acumulado → % a.a. composta."""
    return np.power(np.maximum(fator, 1e-9), 1 / anos) - 1


def simular_acao(
    totais: list[float],
    horizonte: int,
    deflator: float,
    semente: int,
    ticker: str,
    simulacoes: int = SIMULACOES,
) -> dict:
    rng = np.random.default_rng([semente, zlib.crc32(ticker.encode())])
    hist = np.array(totais, dtype=float)
    retornos, _ = monte_carlo.caminhos(rng, hist, simulacoes, horizonte)
    patrimonio = np.cumprod(1 + retornos, axis=1)
    final = patrimonio[:, -1]
    real = final / deflator
    picos = np.maximum.accumulate(np.concatenate([np.ones((simulacoes, 1)), patrimonio], axis=1), axis=1)
    quedas = (patrimonio / picos[:, 1:] - 1).min(axis=1)
    p5, p25, p50, p75, p95 = np.percentile(real, [5, 25, 50, 75, 95])
    return {
        "mediana_real_anual": _pct(_aa(p50, horizonte)),
        "p5_real_anual": _pct(_aa(p5, horizonte)),
        "p25_real_anual": _pct(_aa(p25, horizonte)),
        "p75_real_anual": _pct(_aa(p75, horizonte)),
        "p95_real_anual": _pct(_aa(p95, horizonte)),
        "mediana_final_real": round(float(p50), 4),
        "prob_ganhar_inflacao": _pct((real > 1).mean()),
        "prob_perda_nominal": _pct((final < 1).mean()),
        "prob_dobrar_real": _pct((real >= 2).mean()),
        "prob_queda_30": _pct((quedas <= -0.30).mean()),
        "queda_maxima_mediana": _pct(np.median(quedas)),
    }


def ranking(
    db: Session,
    ipca: dict[int, float],
    inflacao_futura: list[float],
    anos: int = 30,
    horizonte: int = 10,
    semente: int = 0,
    ultimo_ano: int | None = None,
    simulacoes: int = SIMULACOES,
) -> list[dict]:
    ultimo_ano = ultimo_ano or datetime.now().year - 1
    janela = _janela(anos, ultimo_ano)
    futura = list(inflacao_futura[:horizonte])

    # Inflação depois do último ano informado: a média histórica do período
    anos_ipca = [a for a in janela if a in ipca]
    reserva = (
        float(np.prod([1 + ipca[a] / 100 for a in anos_ipca]) ** (1 / len(anos_ipca)) - 1) if anos_ipca else 0.04
    )
    inflacoes = [futura[k] / 100 if k < len(futura) else reserva for k in range(horizonte)]
    deflator = float(np.prod([1 + i for i in inflacoes]))

    versao = db.query(func.count(ScreenerEntry.ticker), func.max(ScreenerEntry.updated_at)).one()
    chave = (anos, horizonte, semente, ultimo_ano, tuple(round(i, 6) for i in inflacoes), simulacoes, tuple(versao))
    if chave in _cache:
        return _cache[chave]

    itens = []
    for e in db.query(ScreenerEntry).filter(ScreenerEntry.retornos_json.isnot(None)).all():
        serie = _por_ano(e, janela)
        if len(serie) < MIN_ANOS:
            continue
        anos_serie = sorted(serie)
        totais = [serie[a]["total"] for a in anos_serie]
        fator = float(np.prod([1 + t for t in totais]))
        hist_aa = _aa(fator, len(totais))
        real_hist = None
        if all(a in ipca for a in anos_serie):
            inf = float(np.prod([1 + ipca[a] / 100 for a in anos_serie]))
            real_hist = _pct(_aa(fator / inf, len(totais)))
        itens.append({
            "ticker": e.ticker,
            "company_name": e.company_name,
            "setor": setor_de(e),
            "price": e.price,
            "pl": e.pl,
            "aprovado_graham": bool(e.aprovado_graham),
            "dy_esperado": dy_base(e),
            "recorrencia": e.recorrencia,
            "previsibilidade": previsibilidade(e),
            "anos": len(totais),
            "ano_inicio": anos_serie[0],
            "ano_fim": anos_serie[-1],
            "retorno_historico_anual": _pct(hist_aa),
            "real_historico_anual": real_hist,
            "volatilidade": _pct(np.std(totais, ddof=1)),
            "pior_ano": _pct(min(totais)),
            **simular_acao(totais, horizonte, deflator, semente, e.ticker, simulacoes),
        })

    if len(_cache) > 20:
        _cache.clear()
    _cache[chave] = itens
    return itens
