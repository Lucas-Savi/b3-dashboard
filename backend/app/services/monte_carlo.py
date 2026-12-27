"""
Simulações de Monte Carlo da carteira (aba "Carteira recomendada").

Método: bootstrap histórico. Cada simulação monta um futuro de `horizonte` anos sorteando, com
reposição, anos reais do período analisado (retorno total e dividendos da carteira naquele ano).
Como cada ano sorteado traz junto o retorno de todas as ações, a correlação entre elas se mantém,
e anos ruins como 2008 ou 2020 podem aparecer mais de uma vez seguidos. Dividendos reinvestidos.

Valores reais: divididos pela inflação esperada acumulada (Focus, ou a informada na tela).
Semente fixa: o mesmo pedido dá o mesmo resultado; o botão "Sortear de novo" troca a semente.
"""

import numpy as np

SIMULACOES = 5000
CAMINHOS_EXEMPLO = 40
BARRAS_HISTOGRAMA = 30
PERCENTIS = (5, 25, 50, 75, 95)


def simular(
    totais: list[float],
    dividendos: list[float],
    horizonte: int,
    inflacao_futura: list[float],
    inflacao_reserva: float,
    semente: int = 0,
    simulacoes: int = SIMULACOES,
) -> dict | None:
    """
    totais / dividendos: frações de cada ano real da carteira (ex.: 0,12 = 12%).
    inflacao_futura: IPCA esperado (%) de cada ano; faltando, usa `inflacao_reserva` (fração).
    """
    if len(totais) < 3 or horizonte < 1:
        return None
    rng = np.random.default_rng(semente)
    anos_hist = np.array(totais, dtype=float)
    divs_hist = np.array(dividendos, dtype=float)
    sorteio = rng.integers(0, len(anos_hist), size=(simulacoes, horizonte))
    retornos = anos_hist[sorteio]
    rend_div = divs_hist[sorteio]

    # Patrimônio no fim de cada ano (múltiplo do valor investido), com a coluna do ano 0 = 1
    patrimonio = np.concatenate(
        [np.ones((simulacoes, 1)), np.cumprod(1 + retornos, axis=1)], axis=1
    )
    inflacao = np.array(
        [(inflacao_futura[k] / 100 if k < len(inflacao_futura) else inflacao_reserva) for k in range(horizonte)]
    )
    deflator = np.concatenate([[1.0], np.cumprod(1 + inflacao)])
    real = patrimonio / deflator

    # Maior queda do pico ao vale (em termos nominais) ao longo de cada caminho
    picos = np.maximum.accumulate(patrimonio, axis=1)
    quedas = (patrimonio / picos - 1).min(axis=1)

    # Dividendos recebidos no último ano, em reais de hoje
    renda_final = patrimonio[:, -2] * rend_div[:, -1] / deflator[-1]

    def pct(m: np.ndarray) -> list[dict]:
        q = np.percentile(m, PERCENTIS, axis=0)
        return [
            {"ano": k, **{f"p{p}": round(float(q[i, k]), 4) for i, p in enumerate(PERCENTIS)}}
            for k in range(m.shape[1])
        ]

    final_real = real[:, -1]
    # Até o percentil 95; as 5% melhores entram todas na última barra (cauda longa achataria o resto)
    lo, hi = np.percentile(final_real, [1, 95])
    contagem, bordas = np.histogram(np.clip(final_real, lo, hi), bins=BARRAS_HISTOGRAMA, range=(lo, hi))

    # Caminhos de exemplo: espalhados pelos percentis do resultado final, para mostrar a variedade
    ordem = np.argsort(final_real)
    escolhidos = ordem[np.linspace(0, simulacoes - 1, CAMINHOS_EXEMPLO).astype(int)]

    return {
        "simulacoes": simulacoes,
        "anos_historicos": len(totais),
        "semente": semente,
        "percentis": pct(patrimonio),
        "percentis_real": pct(real),
        "caminhos_real": [[round(float(x), 4) for x in real[i]] for i in escolhidos],
        "histograma_real": [
            {"de": round(float(bordas[i]), 4), "ate": round(float(bordas[i + 1]), 4), "simulacoes": int(c)}
            for i, c in enumerate(contagem)
        ],
        "prob_perda_nominal": round(float((patrimonio[:, -1] < 1).mean() * 100), 2),
        "prob_perda_real": round(float((final_real < 1).mean() * 100), 2),
        "prob_dobrar_real": round(float((final_real >= 2).mean() * 100), 2),
        "prob_queda_30": round(float((quedas <= -0.30).mean() * 100), 2),
        "queda_maxima_mediana": round(float(np.median(quedas) * 100), 2),
        "queda_maxima_p5": round(float(np.percentile(quedas, 5) * 100), 2),
        "renda_final_real": {
            f"p{p}": round(float(v), 4) for p, v in zip((10, 50, 90), np.percentile(renda_final, [10, 50, 90]))
        },
    }
