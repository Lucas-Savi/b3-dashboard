"""
Simulações de Monte Carlo da carteira (aba "Carteira recomendada").

Método: bootstrap histórico em blocos. Cada simulação monta um futuro de `horizonte` anos com
trechos de anos reais seguidos do período analisado (retorno total e dividendos da carteira),
de tamanho aleatório com média de `BLOCO_MEDIO` anos (bootstrap estacionário de Politis e
Romano). Assim sequências como 2015 → 2016 ou 2008 → 2009 aparecem juntas, e não só anos soltos.
Como cada ano traz o retorno de todas as ações, a correlação entre elas se mantém.

Incerteza da média: com 15–20 anos de história, a média é só uma estimativa. Cada simulação
desloca todos os seus anos (em log) por um valor sorteado de uma t de Student com n − 1 graus de
liberdade e escala desvio / √n, o erro padrão da média. Isso alarga as faixas sem mudar a mediana.

Teste no passado (`testar_no_passado`): para cada janela de anos seguidos da história, simula
usando só os outros anos e confere se o resultado real da janela caiu dentro das faixas.
Dividendos reinvestidos.

Valores reais: divididos pela inflação esperada acumulada (Focus, ou a informada na tela).
Semente fixa: o mesmo pedido dá o mesmo resultado; o botão "Sortear de novo" troca a semente.
"""

import numpy as np

SIMULACOES = 20000
BLOCO_MEDIO = 3  # anos
CAMINHOS_EXEMPLO = 40
BARRAS_HISTOGRAMA = 30
PERCENTIS = (5, 25, 50, 75, 95)


def sortear_anos(rng: np.random.Generator, n: int, simulacoes: int, horizonte: int,
                 bloco: float = BLOCO_MEDIO) -> np.ndarray:
    """Índices (simulações × horizonte) dos anos históricos, em blocos seguidos (circular)."""
    inicio = rng.integers(0, n, size=(simulacoes, horizonte))
    novo = rng.random((simulacoes, horizonte)) < 1 / bloco
    novo[:, 0] = True
    idx = np.empty((simulacoes, horizonte), dtype=int)
    idx[:, 0] = inicio[:, 0]
    for k in range(1, horizonte):
        idx[:, k] = np.where(novo[:, k], inicio[:, k], (idx[:, k - 1] + 1) % n)
    return idx


def desvio_da_media(rng: np.random.Generator, retornos: np.ndarray, simulacoes: int) -> np.ndarray:
    """
    Deslocamento em log de cada simulação pela incerteza da média histórica.
    retornos: anos (vetor) ou anos × ações; o mesmo sorteio vale para todas as ações (correlação).
    Devolve (simulações,) ou (simulações, ações).
    """
    logs = np.log1p(np.maximum(retornos, -0.99))
    n = logs.shape[0]
    if n < 3:
        return np.zeros((simulacoes,) + logs.shape[1:])
    erro = logs.std(axis=0, ddof=1) / np.sqrt(n)
    z = rng.standard_t(n - 1, size=simulacoes)
    return z[:, None] * erro if logs.ndim > 1 else z * erro


def caminhos(rng: np.random.Generator, anos_hist: np.ndarray, simulacoes: int, horizonte: int,
             realista: bool = True) -> tuple[np.ndarray, np.ndarray]:
    """Retornos sorteados (simulações × horizonte [× ações]) e os índices dos anos usados."""
    if not realista:
        idx = rng.integers(0, len(anos_hist), size=(simulacoes, horizonte))
        return anos_hist[idx], idx
    idx = sortear_anos(rng, len(anos_hist), simulacoes, horizonte)
    delta = desvio_da_media(rng, anos_hist, simulacoes)
    logs = np.log1p(np.maximum(anos_hist, -0.99))[idx]
    logs = logs + (delta[:, None, :] if logs.ndim == 3 else delta[:, None])
    return np.expm1(logs), idx


def testar_no_passado(totais: list[float], janela: int = 5, simulacoes: int = 2000,
                      semente: int = 0) -> dict | None:
    """
    Para cada janela de `janela` anos seguidos: simula com os outros anos e vê onde o resultado
    real da janela caiu. Compara o modelo atual com o antigo (anos soltos, média tida como certa).
    """
    hist = np.array(totais, dtype=float)
    n = len(hist)
    janela = min(janela, n // 3)
    if janela < 2 or n - janela < 5:
        return None
    rng = np.random.default_rng(semente)
    out: dict = {"anos_janela": janela, "janelas": n - janela + 1}
    for nome, realista in (("", True), ("_antigo", False)):
        d90 = d50 = abaixo = acima = 0
        for i in range(n - janela + 1):
            real = float(np.prod(1 + hist[i:i + janela]))
            treino = np.concatenate([hist[:i], hist[i + janela:]])
            r, _ = caminhos(rng, treino, simulacoes, janela, realista)
            fim = np.prod(1 + r, axis=1)
            p5, p25, p75, p95 = np.percentile(fim, [5, 25, 75, 95])
            d90 += p5 <= real <= p95
            d50 += p25 <= real <= p75
            abaixo += real < p5
            acima += real > p95
        out |= {f"dentro_90{nome}": int(d90), f"dentro_50{nome}": int(d50),
                f"abaixo_p5{nome}": int(abaixo), f"acima_p95{nome}": int(acima)}
    return out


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
    retornos, sorteio = caminhos(rng, anos_hist, simulacoes, horizonte)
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
        "bloco_medio": BLOCO_MEDIO,
        "teste_passado": testar_no_passado(totais, semente=semente),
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
