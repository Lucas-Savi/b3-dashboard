"""
Aportes mensais (aba "Carteira recomendada" → "Aportes mensais").

Cada ação é simulada separadamente, mês a mês: o valor de cada uma rende o retorno total do ano
(preço + dividendos reinvestidos na própria ação) repartido em 12 meses iguais, e no fim de cada
mês entra o aporte, dividido entre as ações pelos % escolhidos. Sem rebalanceamento: se o aporte
vai mais para uma ação, ela ganha peso com o tempo.

- Cenário base: cada ação rende todo ano a sua média anual composta (CAGR) do período analisado.
- Monte Carlo: o mesmo método de `monte_carlo.py` (blocos de anos reais seguidos + incerteza da
  média), com o mesmo ano para todas as ações, para manter a correlação. Ano em que uma ação ainda não tinha dado usa a
  média das outras naquele ano.
- Aporte corrigido pela inflação esperada (opcional): o valor do aporte sobe a cada janeiro pelo
  IPCA esperado, mantendo o mesmo poder de compra.
- Reais de hoje: valores divididos pelo IPCA esperado acumulado até o mês.
"""

import numpy as np

from app.services.monte_carlo import caminhos

SIMULACOES = 20000
PERCENTIS = (5, 25, 50, 75, 95)


def _matriz(series: list[dict[int, dict]]) -> tuple[np.ndarray, np.ndarray]:
    """Anos × ações de retorno total e dividendos (frações). Falta de dado = média das outras."""
    anos = sorted(set().union(*[set(s) for s in series]))
    tot = np.full((len(anos), len(series)), np.nan)
    div = np.full((len(anos), len(series)), np.nan)
    for j, s in enumerate(series):
        for i, a in enumerate(anos):
            if a in s:
                tot[i, j] = s[a]["total"]
                div[i, j] = s[a]["dividendos"]
    # Só anos em que ao menos metade das ações tem dado
    ok = np.sum(~np.isnan(tot), axis=1) >= max(1, len(series) / 2)
    tot, div = tot[ok], div[ok]
    for m in (tot, div):
        medias = np.nanmean(m, axis=1, keepdims=True)
        idx = np.where(np.isnan(m))
        m[idx] = np.take(medias, idx[0])
    return tot, div


def simular_aportes(
    series: list[dict[int, dict]],
    valores_iniciais: list[float],
    pesos_aporte: list[float],
    dy_esperado: list[float | None],
    aporte_mensal: float,
    horizonte: int,
    inflacao_futura: list[float],
    inflacao_reserva: float,
    corrigir_aporte: bool = True,
    semente: int = 0,
) -> dict | None:
    """
    series: por ação, {ano: {"total", "dividendos"}} (frações) nos anos com dado confiável.
    pesos_aporte: fração do aporte de cada ação (somam 1).
    dy_esperado: DY esperado de cada ação em % (para a renda do cenário base).
    """
    n = len(series)
    if n == 0 or horizonte < 1:
        return None
    tot, div = _matriz(series)
    if len(tot) < 3:
        return None

    v0 = np.array(valores_iniciais, dtype=float)
    w = np.array(pesos_aporte, dtype=float)
    meses = horizonte * 12
    inflacao = np.array(
        [(inflacao_futura[k] / 100 if k < len(inflacao_futura) else inflacao_reserva) for k in range(horizonte)]
    )
    # Deflator no fim de cada mês (IPCA do ano repartido em 12 meses iguais)
    infl_mes = np.repeat((1 + inflacao) ** (1 / 12), 12)
    deflator = np.cumprod(infl_mes)
    # Aporte de cada mês: corrigido a cada janeiro pelo IPCA esperado do ano que passou
    if corrigir_aporte:
        fator_ano = np.concatenate([[1.0], np.cumprod(1 + inflacao)[:-1]])
        aporte = aporte_mensal * np.repeat(fator_ano, 12)
    else:
        aporte = np.full(meses, aporte_mensal)
    aportado = np.cumsum(aporte)
    aportado_real = np.cumsum(aporte / deflator)

    def rodar(ret_anual: np.ndarray) -> np.ndarray:
        """ret_anual: (sims, horizonte, n) → valores no fim de cada ano (sims, horizonte + 1, n)."""
        sims = ret_anual.shape[0]
        mensal = (1 + np.maximum(ret_anual, -0.999)) ** (1 / 12)
        valores = np.empty((sims, horizonte + 1, n))
        atual = np.broadcast_to(v0, (sims, n)).copy()
        valores[:, 0] = atual
        for m in range(meses):
            atual = atual * mensal[:, m // 12] + aporte[m] * w
            if (m + 1) % 12 == 0:
                valores[:, (m + 1) // 12] = atual
        return valores

    # ---------------- Cenário base: CAGR de cada ação
    cagr = np.exp(np.mean(np.log1p(np.maximum(tot, -0.999)), axis=0)) - 1
    base = rodar(np.broadcast_to(cagr, (1, horizonte, n)).copy())[0]
    base_total = base.sum(axis=1)
    dy = np.array([(d or 0.0) / 100 for d in dy_esperado])
    fins_de_ano = [12 * k for k in range(horizonte + 1)]
    pontos_base = []
    for k, m in enumerate(fins_de_ano):
        defl = deflator[m - 1] if m > 0 else 1.0
        renda_ano = float((base[k] * dy).sum())  # dividendos do ano seguinte, no patrimônio de agora
        pontos_base.append({
            "ano": k,
            "patrimonio": round(float(base_total[k]), 2),
            "patrimonio_real": round(float(base_total[k] / defl), 2),
            "aportado": round(float(v0.sum() + (aportado[m - 1] if m > 0 else 0.0)), 2),
            "aportado_real": round(float(v0.sum() + (aportado_real[m - 1] if m > 0 else 0.0)), 2),
            "aporte_mensal": round(float(aporte[min(m, meses - 1)]), 2),
            "renda_mensal": round(renda_ano / 12, 2),
            "renda_mensal_real": round(renda_ano / 12 / defl, 2),
        })
    final = base[-1]
    composicao = [
        {
            "indice": j,
            "inicial": round(float(v0[j]), 2),
            "aportado": round(float(aportado[-1] * w[j]), 2),
            "final": round(float(final[j]), 2),
            "final_real": round(float(final[j] / deflator[-1]), 2),
            "peso_final": round(float(final[j] / final.sum() * 100), 2) if final.sum() > 0 else 0.0,
            "retorno_anual": round(float(cagr[j] * 100), 2),
        }
        for j in range(n)
    ]

    # ---------------- Monte Carlo: anos reais sorteados (o mesmo ano para todas as ações)
    rng = np.random.default_rng(semente)
    retornos, sorteio = caminhos(rng, tot, SIMULACOES, horizonte)
    sim = rodar(retornos)
    total_sim = sim.sum(axis=2)
    defl_anos = np.array([1.0] + [deflator[m - 1] for m in fins_de_ano[1:]])
    real_sim = total_sim / defl_anos
    q = np.percentile(real_sim, PERCENTIS, axis=0)
    percentis_real = [
        {"ano": k, **{f"p{p}": round(float(q[i, k]), 2) for i, p in enumerate(PERCENTIS)}}
        for k in range(horizonte + 1)
    ]
    investido_real_final = v0.sum() + aportado_real[-1]
    # Renda do último ano: dividendos do ano sorteado sobre o patrimônio do início dele
    inicio_ultimo = sim[:, horizonte - 1]
    renda_final = (inicio_ultimo * div[sorteio[:, -1]]).sum(axis=1) / 12 / deflator[-1]

    return {
        "simulacoes": SIMULACOES,
        "anos_historicos": len(tot),
        "base": pontos_base,
        "composicao": composicao,
        "percentis_real": percentis_real,
        "prob_abaixo_aportado_real": round(float((real_sim[:, -1] < investido_real_final).mean() * 100), 2),
        "prob_abaixo_aportado_nominal": round(
            float((total_sim[:, -1] < v0.sum() + aportado[-1]).mean() * 100), 2
        ),
        "prob_dobrar_aportado_real": round(float((real_sim[:, -1] >= 2 * investido_real_final).mean() * 100), 2),
        "renda_mensal_final_real": {
            f"p{p}": round(float(v), 2) for p, v in zip((10, 50, 90), np.percentile(renda_final, [10, 50, 90]))
        },
    }
