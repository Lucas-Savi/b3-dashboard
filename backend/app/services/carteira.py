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
from app.services import retorno_real
from app.services.ranking import dy_base
from app.services.setores import SETORES

ANOS_PADRAO = 10
# Ação com menos anos de cotação que isso no período fica fora da montagem automática
MIN_ANOS = 5
ESTRATEGIAS = ("rentabilidade", "risco", "recorrencia")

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


def _por_ano(e: ScreenerEntry, janela: list[int]) -> dict[int, dict]:
    """{ano: {"total": fração, "dividendos": fração}} só nos anos da janela."""
    if not e.retornos_json:
        return {}
    dentro = set(janela)
    return {
        r["ano"]: {
            "total": (r["valorizacao"] + r["dividendos"]) / 100,
            "dividendos": r["dividendos"] / 100,
        }
        for r in json.loads(e.retornos_json)
        if r["ano"] in dentro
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


def _pct(v: float | None, casas: int = 2) -> float | None:
    return None if v is None else round(v * 100, casas)


def _resumo_acao(e: ScreenerEntry, serie: dict[int, dict], ipca: dict[int, float], anos: int, ultimo_ano: int):
    resumo = retorno_real.resumir(json.loads(e.retornos_json), ipca, anos, ultimo_ano) if e.retornos_json else None
    totais = [serie[a]["total"] for a in sorted(serie)]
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
        "anos": resumo["anos"] if resumo else len(serie),
        "retorno_total_anual": resumo["retorno_total_anual"] if resumo else None,
        "retorno_real_anual": resumo["retorno_real_anual"] if resumo else None,
        "valorizacao_anual": resumo["valorizacao_anual"] if resumo else None,
        "volatilidade": _pct(_volatilidade(totais)),
        "pior_ano": _pct(min(totais)) if totais else None,
    }


def analisar(
    db: Session,
    itens: list[tuple[str, float]],
    ipca: dict[int, float],
    anos: int = ANOS_PADRAO,
    valor: float | None = None,
    ultimo_ano: int | None = None,
) -> dict:
    """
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
        acao = _resumo_acao(e, serie, ipca, anos, ultimo_ano)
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
        return resultado | {"historico": []}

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
    return resultado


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

    analise = analisar(db, [(e.ticker, 1.0) for e, _ in escolhidas], ipca, anos, valor, ultimo_ano)
    return analise | {"estrategia": estrategia, "candidatas": len(candidatas)}
