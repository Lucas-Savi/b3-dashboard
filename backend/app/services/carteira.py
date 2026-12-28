"""
Carteira recomendada: rentabilidade esperada de uma carteira escolhida e montagem automática.

Tudo sai do cache do screener (POST /api/screener/refresh):
- retornos por ano-calendário (`retornos_json`: valorização + proventos de cada ano, como na
  aba "Retorno real");
- DY 5A / DY 12M, recorrência e estabilidade dos proventos (como na aba "Dividendos").

Carteira com pesos w (somam 100%), rebalanceada no fim de cada ano:
    retorno do ano      = Σ w × (valorização + dividendos) das ações com dado no ano
                          (pesos redistribuídos entre as que têm dado; ver `cobertura`)
    retorno esperado    = média anual composta desses retornos no período (histórico)
    dividendos esperados= Σ w × DY base (DY 5A, ou DY 12M sem 5 anos): o rendimento atual estimado
    risco (volatilidade)= desvio padrão dos retornos anuais da carteira
    estabilidade da renda = 100 × (1 − CV dos dividendos anuais da carteira, em % do capital)

Montagem automática (mesmo universo de candidatas para as três estratégias: pagou provento nos
últimos 12 meses, recorrência e DY mínimos, ao menos `MIN_ANOS` anos de cotação):
    rentabilidade: maior retorno total a.a. no período
    risco:         escolhe uma a uma a ação que deixa a carteira (pesos iguais) com a menor
                   volatilidade, começando pela menos volátil
    recorrência:   maior previsibilidade = média de recorrência e estabilidade; empate: maior DY
Uma ação por empresa (ITUB3 e ITUB4 contam como uma) e no máximo `max_por_setor` por setor.
"""

import json
import math
from datetime import datetime
from statistics import mean, pstdev, stdev

from sqlalchemy.orm import Session

from app.models.stock import ScreenerEntry
from app.services import aportes as aportes_svc
from app.services import monte_carlo
from app.services.ranking import dy_base
from app.services.setores import SETORES

ANOS_PADRAO = 10
# Ação com menos anos de cotação que isso no período fica fora da montagem automática
MIN_ANOS = 5
ESTRATEGIAS = ("rentabilidade", "risco", "recorrencia")
# "Máximo": anos suficientes para pegar todo o histórico do Yahoo (desde 2000)
ANOS_MAX = 30
HORIZONTE_PADRAO = 10
Z_FAIXA = 1.2816  # percentis 10% e 90% da normal

def empresa_de(ticker: str) -> str:
    """ITUB3, ITUB4 → ITUB (a mesma empresa)."""
    return ticker[:4]


_SETOR_POR_EMPRESA = {empresa_de(t): setor for setor, tickers in SETORES.items() for t in tickers}


def setor_de(e: ScreenerEntry) -> str:
    """Setor da aba Setores (mais fino) quando a empresa está lá; senão o setor do Yahoo."""
    return _SETOR_POR_EMPRESA.get(empresa_de(e.ticker)) or e.sector or "Sem setor"


def previsibilidade(e: ScreenerEntry) -> float | None:
    if e.recorrencia is None or e.estabilidade is None:
        return None
    return round((e.recorrencia + e.estabilidade) / 2, 2)


def _janela(anos: int, ultimo_ano: int) -> list[int]:
    return list(range(ultimo_ano - anos + 1, ultimo_ano + 1))


def _inicio_proventos(retornos: list[dict]) -> int | None:
    """
    Primeiro ano com provento registrado. O Yahoo só tem proventos das ações da B3 a partir de
    2005–2010, embora tenha cotações desde 2000: antes disso, "0 de dividendo" é falta de dado
    (Itaú, por exemplo, sempre pagou). Por isso, nos anos anteriores ao primeiro provento a ação
    fica fora das contas de retorno total. Quem nunca registrou provento usa todos os anos.
    """
    return min((r["ano"] for r in retornos if r["dividendos"] > 0), default=None)


def _por_ano(e: ScreenerEntry, janela: list[int]) -> dict[int, dict]:
    """{ano: {"total": fração, "dividendos": fração}} nos anos da janela com proventos confiáveis."""
    if not e.retornos_json:
        return {}
    retornos = json.loads(e.retornos_json)
    inicio = _inicio_proventos(retornos) or 0
    dentro = set(janela)
    return {
        r["ano"]: {
            "total": (r["valorizacao"] + r["dividendos"]) / 100,
            "dividendos": r["dividendos"] / 100,
        }
        for r in retornos
        if r["ano"] in dentro and r["ano"] >= inicio
    }


def _serie_carteira(series: list[dict[int, dict]], pesos: list[float], janela: list[int]) -> list[dict]:
    """Retorno da carteira em cada ano, com os pesos das ações sem dado redistribuídos."""
    resultado = []
    for ano in janela:
        soma_w = total = divs = 0.0
        for serie, w in zip(series, pesos):
            if ano in serie:
                soma_w += w
                total += w * serie[ano]["total"]
                divs += w * serie[ano]["dividendos"]
        if soma_w <= 0:
            continue
        resultado.append({
            "ano": ano,
            "total": total / soma_w,
            "dividendos": divs / soma_w,
            "cobertura": soma_w,
        })
    return resultado


def _volatilidade(retornos: list[float]) -> float | None:
    return stdev(retornos) if len(retornos) >= 2 else None


def _correlacao(a: dict[int, dict], b: dict[int, dict]) -> float | None:
    anos = sorted(set(a) & set(b))
    if len(anos) < 4:
        return None
    xa = [a[y]["total"] for y in anos]
    xb = [b[y]["total"] for y in anos]
    ma, mb = mean(xa), mean(xb)
    cov = sum((x - ma) * (y - mb) for x, y in zip(xa, xb))
    va = sum((x - ma) ** 2 for x in xa)
    vb = sum((y - mb) ** 2 for y in xb)
    if va <= 0 or vb <= 0:
        return None
    return cov / math.sqrt(va * vb)


def _anual(fator: float, anos: int) -> float | None:
    """Média anual composta de um fator acumulado em `anos` anos."""
    if anos <= 0:
        return None
    return fator ** (1 / anos) - 1 if fator > 0 else -1.0


def _pct(v: float | None, casas: int = 2) -> float | None:
    return None if v is None else round(v * 100, casas)


def _resumo_acao(e: ScreenerEntry, serie: dict[int, dict], ipca: dict[int, float], janela: list[int]):
    totais = [serie[a]["total"] for a in sorted(serie)]
    total_aa = _anual(math.prod(1 + t for t in totais), len(totais))
    anos_ipca = [a for a in serie if a in ipca]
    real_aa = None
    if total_aa is not None and len(anos_ipca) == len(serie):
        inflacao = _anual(math.prod(1 + ipca[a] / 100 for a in anos_ipca), len(anos_ipca))
        real_aa = (1 + total_aa) / (1 + inflacao) - 1
    return {
        "ticker": e.ticker,
        "company_name": e.company_name,
        "setor": setor_de(e),
        "price": e.price,
        "pl": e.pl,
        "aprovado_graham": bool(e.aprovado_graham),
        "dy_esperado": dy_base(e),
        "dy_12m": e.dy_12m,
        "recorrencia": e.recorrencia,
        "estabilidade": e.estabilidade,
        "previsibilidade": previsibilidade(e),
        "anos": len(serie),
        "retorno_total_anual": _pct(total_aa),
        "retorno_real_anual": _pct(real_aa),
        "valorizacao_anual": _pct(_anual(math.prod(1 + v["total"] - v["dividendos"] for v in serie.values()), len(serie))),
        "volatilidade": _pct(_volatilidade(totais)),
        "pior_ano": _pct(min(totais)) if totais else None,
        "historico": _historico_acao(e, janela),
    }


def _historico_acao(e: ScreenerEntry, janela: list[int]) -> list[dict]:
    """Todos os anos da janela com cotação; `sem_proventos` = antes do primeiro provento no Yahoo."""
    if not e.retornos_json:
        return []
    retornos = json.loads(e.retornos_json)
    inicio = _inicio_proventos(retornos) or 0
    dentro = set(janela)
    return [
        {
            "ano": r["ano"],
            "total": round(r["valorizacao"] + r["dividendos"], 2),
            "dividendos": round(r["dividendos"], 2),
            "valorizacao": round(r["valorizacao"], 2),
            "sem_proventos": r["ano"] < inicio,
        }
        for r in retornos
        if r["ano"] in dentro
    ]


def analisar(
    db: Session,
    itens: list[tuple[str, float]],
    ipca: dict[int, float],
    anos: int = ANOS_PADRAO,
    valor: float | None = None,
    ultimo_ano: int | None = None,
    horizonte: int = HORIZONTE_PADRAO,
    inflacao_futura: list[float] | None = None,
    semente: int = 0,
) -> dict:
    """
    semente: semente do sorteio das simulações de Monte Carlo.
    inflacao_futura: IPCA esperado (%) de cada ano da projeção, do próximo ano em diante.
    itens: [(ticker, peso em %)]. Sem peso (0 ou vazio) = divide igualmente o que falta para 100%;
    se os pesos passam de 100%, tudo é reescalado para somar 100%.
    Tickers fora do cache voltam em `nao_encontrados`.
    """
    ultimo_ano = ultimo_ano or datetime.now().year - 1
    janela = _janela(anos, ultimo_ano)

    entradas: list[tuple[ScreenerEntry, float]] = []
    nao_encontrados: list[str] = []
    vistos: set[str] = set()
    for ticker, peso in itens:
        ticker = ticker.strip().upper()
        if not ticker or ticker in vistos:
            continue
        vistos.add(ticker)
        e = db.get(ScreenerEntry, ticker)
        if e is None:
            nao_encontrados.append(ticker)
        else:
            entradas.append((e, peso if peso and peso > 0 else None))

    if not entradas:
        return {"anos": anos, "ultimo_ano": ultimo_ano, "acoes": [], "nao_encontrados": nao_encontrados}

    # Pesos em %: as ações sem peso dividem igualmente o que falta para 100% (todas sem peso = iguais)
    informado = sum(p for _, p in entradas if p is not None)
    sem_peso = sum(1 for _, p in entradas if p is None)
    if sem_peso:
        resto = max(0.0, 100.0 - informado) / sem_peso if informado > 0 else 1.0
        entradas = [(e, resto if p is None else p) for e, p in entradas]
    if sum(p for _, p in entradas) <= 0:
        entradas = [(e, 1.0) for e, _ in entradas]
    soma = sum(p for _, p in entradas)
    pesos = [p / soma for _, p in entradas]
    series = [_por_ano(e, janela) for e, _ in entradas]
    carteira = _serie_carteira(series, pesos, janela)

    acoes = []
    for (e, _), w, serie in zip(entradas, pesos, series):
        acao = _resumo_acao(e, serie, ipca, janela)
        acao["peso"] = round(w * 100, 2)
        acoes.append(acao)

    def media_ponderada(campo: str) -> float | None:
        validos = [(a[campo], a["peso"]) for a in acoes if a[campo] is not None]
        if not validos:
            return None
        return round(sum(v * p for v, p in validos) / sum(p for _, p in validos), 2)

    dy = media_ponderada("dy_esperado")
    resultado: dict = {
        "anos": anos,
        "ultimo_ano": ultimo_ano,
        "acoes": acoes,
        "nao_encontrados": nao_encontrados,
        "dy_esperado": dy,
        "recorrencia": media_ponderada("recorrencia"),
        "estabilidade": media_ponderada("estabilidade"),
        "valor": valor,
        "renda_anual": round(valor * dy / 100, 2) if valor and dy is not None else None,
        "renda_mensal": round(valor * dy / 100 / 12, 2) if valor and dy is not None else None,
    }

    # Correlação média entre os pares (quanto menor, mais a carteira se protege)
    pares = [
        c
        for i in range(len(series))
        for j in range(i + 1, len(series))
        if (c := _correlacao(series[i], series[j])) is not None
    ]
    resultado["correlacao_media"] = round(mean(pares), 2) if pares else None

    if not carteira:
        return resultado | {"historico": [], "projecao": []}

    totais = [c["total"] for c in carteira]
    divs = [c["dividendos"] for c in carteira]
    n = len(carteira)
    fator = math.prod(1 + t for t in totais)
    fator_preco = math.prod(1 + t - d for t, d in zip(totais, divs))
    anos_ipca = [c["ano"] for c in carteira if c["ano"] in ipca]
    fator_ipca = math.prod(1 + ipca[a] / 100 for a in anos_ipca) if anos_ipca else None
    retorno_aa = fator ** (1 / n) - 1 if fator > 0 else -1.0
    inflacao_aa = fator_ipca ** (1 / len(anos_ipca)) - 1 if fator_ipca else None
    vol = _volatilidade(totais)
    media_aritmetica = mean(totais)
    media_divs = mean(divs)

    resultado |= {
        "anos_com_dado": n,
        "ano_inicio": carteira[0]["ano"],
        "ano_fim": carteira[-1]["ano"],
        "retorno_esperado": _pct(retorno_aa),
        "valorizacao_anual": _pct(fator_preco ** (1 / n) - 1 if fator_preco > 0 else -1.0),
        "inflacao_anual": _pct(inflacao_aa),
        "retorno_real_esperado": _pct((1 + retorno_aa) / (1 + inflacao_aa) - 1) if inflacao_aa is not None else None,
        "volatilidade": _pct(vol),
        # Faixa de 1 desvio padrão em torno da média: onde caíram cerca de 2 a cada 3 anos
        "faixa_min": _pct(media_aritmetica - vol) if vol is not None else None,
        "faixa_max": _pct(media_aritmetica + vol) if vol is not None else None,
        "pior_ano": _pct(min(totais)),
        "melhor_ano": _pct(max(totais)),
        "anos_negativos": sum(1 for t in totais if t < 0),
        "estabilidade_renda": (
            round(max(0.0, min(100.0, 100 * (1 - pstdev(divs) / media_divs))), 2)
            if n >= 3 and media_divs > 0 else None
        ),
        "anos_sem_dividendo": sum(1 for d in divs if d <= 0),
        "retorno_acumulado": _pct(fator - 1),
        "historico": [
            {
                "ano": c["ano"],
                "total": _pct(c["total"]),
                "dividendos": _pct(c["dividendos"]),
                "valorizacao": _pct(c["total"] - c["dividendos"]),
                "ipca": ipca.get(c["ano"]),
                "real": _pct((1 + c["total"]) / (1 + ipca[c["ano"]] / 100) - 1) if c["ano"] in ipca else None,
                "cobertura": round(c["cobertura"] * 100, 2),
            }
            for c in carteira
        ],
    }
    if valor:
        resultado["valor_final_historico"] = round(valor * fator, 2)
    futura = (inflacao_futura or [])[:horizonte]
    resultado["projecao"] = projetar(totais, retorno_aa, inflacao_aa, dy, horizonte, futura)
    resultado["monte_carlo"] = monte_carlo.simular(totais, divs, horizonte, futura, inflacao_aa or 0.0, semente)
    if futura:
        inflacao_esperada_aa = math.prod(1 + i / 100 for i in futura) ** (1 / len(futura)) - 1
        resultado["inflacao_esperada_anual"] = _pct(inflacao_esperada_aa)
        resultado["retorno_real_futuro"] = _pct((1 + retorno_aa) / (1 + inflacao_esperada_aa) - 1)
    return resultado


def projetar(
    totais: list[float],
    retorno_aa: float,
    inflacao_aa: float | None,
    dy: float | None,
    horizonte: int = HORIZONTE_PADRAO,
    inflacao_futura: list[float] | None = None,
) -> list[dict]:
    """
    Projeção para os próximos `horizonte` anos, supondo que a carteira repita o comportamento do
    período: crescimento mediano = retorno a.a. histórico; faixa pelo desvio padrão dos retornos
    anuais em escala logarítmica, que se abre com √anos (modelo lognormal):
        fator(k) = exp(μ·k + z·σ·√k), μ = ln(1 + retorno a.a.), σ = desvio de ln(1 + retorno do ano)
    z = ±1,2816 → 10% de chance de ficar abaixo do pessimista e 10% de passar do otimista.
    Real = fator ÷ Π (1 + IPCA esperado de cada ano) (Focus; sem ele, a inflação média do período).
    Dividendos do ano = fator do início do ano × DY.
    """
    if len(totais) < 3 or retorno_aa <= -1:
        return []
    logs = [math.log(1 + t) for t in totais if t > -1]
    if len(logs) < 3:
        return []
    mu = math.log(1 + retorno_aa)
    sigma = stdev(logs)
    inf = inflacao_aa or 0.0
    futura = inflacao_futura or []
    pontos = []
    deflator = 1.0
    deflator_anterior = 1.0
    for k in range(horizonte + 1):
        if k > 0:
            deflator_anterior = deflator
            deflator *= 1 + (futura[k - 1] / 100 if k - 1 < len(futura) else inf)
        base = math.exp(mu * k)
        abre = Z_FAIXA * sigma * math.sqrt(k)
        anterior = math.exp(mu * (k - 1)) if k > 0 else None
        dividendos = anterior * dy / 100 if anterior is not None and dy is not None else None
        pontos.append({
            "ano": k,
            "base": round(base, 4),
            "pessimista": round(math.exp(mu * k - abre), 4),
            "otimista": round(math.exp(mu * k + abre), 4),
            "base_real": round(base / deflator, 4),
            "pessimista_real": round(math.exp(mu * k - abre) / deflator, 4),
            "otimista_real": round(math.exp(mu * k + abre) / deflator, 4),
            "inflacao": round(futura[k - 1], 2) if 0 < k <= len(futura) else None,
            "dividendos": round(dividendos, 4) if dividendos is not None else None,
            # Dividendos pagos ao longo do ano, no meio do caminho entre os deflatores do início e do fim
            "dividendos_real": (
                round(dividendos / math.sqrt(deflator * deflator_anterior), 4) if dividendos is not None else None
            ),
        })
    return pontos


def _candidatas(
    db: Session,
    janela: list[int],
    recorrencia_min: float | None,
    dy_min: float | None,
    apenas_graham: bool,
) -> list[tuple[ScreenerEntry, dict[int, dict]]]:
    anos_min = min(MIN_ANOS, len(janela))
    candidatas = []
    for e in db.query(ScreenerEntry).all():
        if not e.dy_12m or e.dy_12m <= 0:  # sem provento nos últimos 12 meses
            continue
        if apenas_graham and not e.aprovado_graham:
            continue
        if recorrencia_min is not None and (e.recorrencia is None or e.recorrencia < recorrencia_min):
            continue
        base = dy_base(e)
        if dy_min is not None and (base is None or base < dy_min):
            continue
        serie = _por_ano(e, janela)
        # Precisa de cotação no último ano e de anos suficientes
        if janela[-1] not in serie or len(serie) < anos_min:
            continue
        candidatas.append((e, serie))
    return candidatas


def _cagr(serie: dict[int, dict]) -> float:
    fator = math.prod(1 + v["total"] for v in serie.values())
    return fator ** (1 / len(serie)) - 1 if fator > 0 else -1.0


def montar(
    db: Session,
    estrategia: str,
    ipca: dict[int, float],
    n: int = 10,
    max_por_setor: int = 2,
    recorrencia_min: float | None = 80.0,
    dy_min: float | None = 4.0,
    apenas_graham: bool = False,
    anos: int = ANOS_PADRAO,
    valor: float | None = None,
    ultimo_ano: int | None = None,
    horizonte: int = HORIZONTE_PADRAO,
    inflacao_futura: list[float] | None = None,
    semente: int = 0,
) -> dict:
    ultimo_ano = ultimo_ano or datetime.now().year - 1
    janela = _janela(anos, ultimo_ano)
    candidatas = _candidatas(db, janela, recorrencia_min, dy_min, apenas_graham)

    escolhidas: list[tuple[ScreenerEntry, dict[int, dict]]] = []
    empresas: set[str] = set()
    por_setor: dict[str, int] = {}

    def cabe(e: ScreenerEntry) -> bool:
        return empresa_de(e.ticker) not in empresas and por_setor.get(setor_de(e), 0) < max_por_setor

    def escolher(item: tuple[ScreenerEntry, dict[int, dict]]) -> None:
        e = item[0]
        escolhidas.append(item)
        empresas.add(empresa_de(e.ticker))
        por_setor[setor_de(e)] = por_setor.get(setor_de(e), 0) + 1

    if estrategia == "risco":
        def vol_com(extra: tuple[ScreenerEntry, dict[int, dict]]) -> float:
            series = [s for _, s in escolhidas] + [extra[1]]
            pesos = [1 / len(series)] * len(series)
            totais = [c["total"] for c in _serie_carteira(series, pesos, janela)]
            # Desempate: maior retorno
            return (_volatilidade(totais) or 0.0) - 1e-6 * _cagr(extra[1])

        restantes = list(candidatas)
        while len(escolhidas) < n:
            opcoes = [c for c in restantes if cabe(c[0])]
            if not opcoes:
                break
            melhor = min(opcoes, key=vol_com)
            escolher(melhor)
            restantes.remove(melhor)
    else:
        if estrategia == "rentabilidade":
            chave = lambda c: (-_cagr(c[1]), -(dy_base(c[0]) or 0))  # noqa: E731
        else:
            chave = lambda c: (-(previsibilidade(c[0]) or 0), -(dy_base(c[0]) or 0))  # noqa: E731
        for c in sorted(candidatas, key=chave):
            if len(escolhidas) >= n:
                break
            if cabe(c[0]):
                escolher(c)

    analise = analisar(db, [(e.ticker, 1.0) for e, _ in escolhidas], ipca, anos, valor, ultimo_ano, horizonte, inflacao_futura, semente)
    return analise | {"estrategia": estrategia, "candidatas": len(candidatas)}


def simular_aportes(
    db: Session,
    itens: list[tuple[str, float, float | None]],
    aporte_mensal: float,
    ipca: dict[int, float],
    anos: int = ANOS_PADRAO,
    horizonte: int = HORIZONTE_PADRAO,
    inflacao_futura: list[float] | None = None,
    corrigir_aporte: bool = True,
    semente: int = 0,
    ultimo_ano: int | None = None,
    otimizar: bool = False,
) -> dict:
    """
    otimizar: em vez de simular, devolve a distribuição do aporte que maximiza o patrimônio final
    mediano (`aportes.otimizar_pesos`), comparada com a distribuição informada.
    itens: [(ticker, valor já investido em R$, % do aporte)]. % vazio = divide igualmente o que
    falta para 100%; se passar de 100%, tudo é reescalado.
    """
    ultimo_ano = ultimo_ano or datetime.now().year - 1
    janela = _janela(anos, ultimo_ano)
    entradas: list[tuple[ScreenerEntry, float, float | None]] = []
    nao_encontrados: list[str] = []
    vistos: set[str] = set()
    for ticker, valor, pct in itens:
        ticker = ticker.strip().upper()
        if not ticker or ticker in vistos:
            continue
        vistos.add(ticker)
        e = db.get(ScreenerEntry, ticker)
        if e is None:
            nao_encontrados.append(ticker)
        else:
            entradas.append((e, max(valor or 0.0, 0.0), pct if pct is not None and pct > 0 else None))
    resposta: dict = {"anos": anos, "horizonte": horizonte, "nao_encontrados": nao_encontrados, "acoes": []}
    if not entradas:
        return resposta

    informado = sum(p for _, _, p in entradas if p is not None)
    sem_pct = sum(1 for _, _, p in entradas if p is None)
    resto = (max(0.0, 100.0 - informado) / sem_pct if informado > 0 else 100.0 / sem_pct) if sem_pct else 0.0
    pcts = [resto if p is None else p for _, _, p in entradas]
    soma = sum(pcts) or 1.0
    pesos = [p / soma for p in pcts]

    series = [_por_ano(e, janela) for e, _, _ in entradas]
    anos_ipca = [a for a in janela if a in ipca]
    inflacao_hist = (
        math.prod(1 + ipca[a] / 100 for a in anos_ipca) ** (1 / len(anos_ipca)) - 1 if anos_ipca else 0.04
    )
    futura = (inflacao_futura or [])[:horizonte]
    if otimizar:
        sugestao = aportes_svc.otimizar_pesos(
            series, [v for _, v, _ in entradas], pesos, aporte_mensal, horizonte, futura,
            inflacao_hist, corrigir_aporte, semente,
        )
        if not sugestao:
            return resposta | {"distribuicao": []}
        return resposta | {k: v for k, v in sugestao.items() if k != "pcts"} | {
            "distribuicao": [
                {"ticker": e.ticker, "pct_atual": round(w * 100, 2), "pct_sugerido": p}
                for (e, _, _), w, p in zip(entradas, pesos, sugestao["pcts"])
            ]
        }
    resultado = aportes_svc.simular_aportes(
        series,
        [v for _, v, _ in entradas],
        pesos,
        [dy_base(e) for e, _, _ in entradas],
        aporte_mensal,
        horizonte,
        futura,
        inflacao_hist,
        corrigir_aporte,
        semente,
    )
    resposta["acoes"] = [
        {
            "ticker": e.ticker,
            "company_name": e.company_name,
            "valor_inicial": v,
            "pct_aporte": round(w * 100, 2),
            "aporte_mensal": round(aporte_mensal * w, 2),
            "dy_esperado": dy_base(e),
            "anos": len(s),
        }
        for (e, v, _), w, s in zip(entradas, pesos, series)
    ]
    if futura:
        resposta["inflacao_esperada_anual"] = _pct(math.prod(1 + i / 100 for i in futura) ** (1 / len(futura)) - 1)
    if resultado:
        for c in resultado["composicao"]:
            c["ticker"] = entradas[c.pop("indice")][0].ticker
        resposta |= resultado
    return resposta
