"""
Swing trade (aba "Swing trade"): Monte Carlo de curto prazo (1 mês ≈ 21 pregões) de todas as ações.

Dados: fechamentos ajustados (proventos e desdobramentos) e volumes diários do Yahoo dos últimos
5 anos de todas as ações do cache do screener + Ibovespa, na tabela `historico_diario`.

Método, por ação (sozinha):
  1. Retornos diários em log dos últimos `anos` anos (dias com variação acima de +100% ou abaixo
     de −80% são erro de dado e saem).
  2. Volatilidade recente (padrão): cada retorno é dividido pela volatilidade da época (média móvel
     exponencial dos quadrados, λ = 0,94, a do RiskMetrics) e multiplicado pela volatilidade de
     hoje ("filtered historical simulation"). Assim um mês calmo depois de um ano agitado não herda
     o risco antigo, e vice-versa. Com `vol=historica`, usa os retornos como foram.
  3. Bootstrap em blocos de dias seguidos (média de 5 pregões, bootstrap estacionário), igual ao
     das abas Carteira e Monte Carlo, mas com dias em vez de anos: sequências de alta ou queda
     aparecem juntas.
  4. Incerteza da média: cada futuro desloca todos os seus dias por t de Student × erro padrão.
  5. 10.000 futuros de `horizonte` pregões. Resultado = retorno total (preço ajustado).

Por ação: percentis do retorno no fim do período (5, 10, 25, 50, 75, 90, 95), chance de terminar
em alta, de terminar acima do alvo / abaixo do stop, de tocar o alvo / o stop em algum dia do
caminho (fechamento) e de tocar o alvo antes do stop.

Avaliação (`avaliar`): recebe as previsões baixadas na tela (CSV) e compara com o que aconteceu:
em que faixa da simulação o retorno real caiu, quantas caíram na faixa de 90% e de 50% (o esperado
é 90% e 50%), acerto da direção, calibração da chance de alta, e se as primeiras do ranking
renderam mais que a média e que o Ibovespa. O teste no passado (`teste_passado`) faz o mesmo
automaticamente para cada mês dos últimos 12, simulando só com os dados até a data de cada mês.
"""

import asyncio
import json
from dataclasses import astuple, dataclass
import math
import zlib
from datetime import date, datetime, timedelta

import numpy as np
import pandas as pd
import yfinance as yf
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.stock import HistoricoDiario, ScreenerEntry
from app.services import monte_carlo
from app.services.carteira import setor_de
from app.services.ranking import dy_base
from app.services.screener import IBOVESPA_TICKERS

IBOV = "IBOV"
IBOV_YAHOO = "^BVSP"
PERIODO_DOWNLOAD = "5y"
LOTE_DOWNLOAD = 50

SIMULACOES = 10000
SIMULACOES_TESTE = 1000
BLOCO_MEDIO = 5  # pregões
LAMBDA = 0.94
MIN_DIAS = 120
LOG_MIN = math.log(0.2)  # −80% em um dia
LOG_MAX = math.log(2.0)  # +100% em um dia
DIAS_VOLUME = 21
PERCENTIS = (5, 10, 25, 50, 75, 90, 95)
CAMINHOS_EXEMPLO = 30

# Imposto de renda em ações, operação comum (swing trade) de pessoa física: 15% sobre o lucro
# líquido (venda − compra − custos). Isento se o total de vendas de ações no mês não passar de
# R$ 20.000 (o limite é das vendas, não do lucro; day trade e ETFs não têm isenção). O IRRF
# "dedo-duro" (0,005% da venda) é retido pela corretora e descontado do DARF, então já está nos 15%.
ALIQUOTA_IR = 0.15
LIMITE_ISENCAO = 20000.0


@dataclass(frozen=True)
class Trade:
    valor: float                # R$ investidos na compra
    outras_vendas: float = 0.0  # outras vendas de ações no mesmo mês (contam para o limite de isenção)
    custo_pct: float = 0.03     # emolumentos B3 + corretagem em % de cada ordem (compra e venda)
    corretagem: float = 0.0     # R$ fixos por ordem


def resultado_trade(final: np.ndarray, t: Trade) -> dict[str, np.ndarray]:
    """Lucro, imposto e líquido em R$ de cada futuro (final = retorno total do período, em fração)."""
    venda = t.valor * (1 + final)
    custos = (t.valor + venda) * t.custo_pct / 100 + 2 * t.corretagem
    lucro = venda - t.valor - custos
    isento = venda + t.outras_vendas <= LIMITE_ISENCAO
    imposto = np.where((lucro > 0) & ~isento, ALIQUOTA_IR * lucro, 0.0)
    return {"lucro": lucro, "imposto": imposto, "liquido": lucro - imposto, "custos": custos}


def resumir_trade(final: np.ndarray, t: Trade) -> dict:
    r = resultado_trade(final, t)
    liq = r["liquido"]
    # Percentis do líquido direto dos futuros: a isenção faz o líquido não acompanhar o retorno
    # em linha reta (passar do limite de vendas pode render menos que ficar logo abaixo)
    p5, p50, p95 = np.percentile(liq, [5, 50, 95])
    i50 = int(np.argsort(liq)[len(liq) // 2])
    return {
        "valor": t.valor,
        "lucro_mediano": round(float(np.median(r["lucro"])), 2),
        "imposto_mediano": round(float(r["imposto"][i50]), 2),
        "imposto_medio": round(float(r["imposto"].mean()), 2),
        "custos_medios": round(float(r["custos"].mean()), 2),
        "liquido_mediano": round(float(p50), 2),
        "liquido_medio": round(float(liq.mean()), 2),
        "liquido_p5": round(float(p5), 2),
        "liquido_p95": round(float(p95), 2),
        "retorno_liquido_mediano": round(float(p50) / t.valor * 100, 2),
        "prob_pagar_imposto": _pct((r["imposto"] > 0).mean()),
        "prob_lucro_liquido": _pct((liq > 0).mean()),
    }


_status: dict = {"running": False, "started_at": None, "finished_at": None, "processed": 0, "total": 0, "errors": 0}
_memo: dict = {"chave": None, "series": None}
_cache: dict[tuple, list[dict]] = {}


def get_status() -> dict:
    return dict(_status)


# ---------------------------------------------------------------- download e cache


def _baixar(simbolos: list[str], **kwargs) -> dict[str, pd.DataFrame]:
    """{símbolo: DataFrame(fechamento, volume)} com índice de datas sem fuso."""
    if not simbolos:
        return {}
    dados = yf.download(
        simbolos, interval="1d", auto_adjust=True, progress=False, threads=True, group_by="column", **kwargs
    )
    if dados is None or dados.empty:
        return {}
    fech, vol = dados["Close"], dados["Volume"]
    if isinstance(fech, pd.Series):
        fech, vol = fech.to_frame(simbolos[0]), vol.to_frame(simbolos[0])
    resultado = {}
    for s in fech.columns:
        df = pd.DataFrame({"fechamento": fech[s], "volume": vol[s] if s in vol else np.nan}).dropna(
            subset=["fechamento"]
        )
        df = df[df["fechamento"] > 0]
        if df.empty:
            continue
        if df.index.tz is not None:
            df.index = df.index.tz_localize(None)
        resultado[str(s)] = df
    return resultado


def _ticker(simbolo: str) -> str:
    return IBOV if simbolo == IBOV_YAHOO else simbolo.removesuffix(".SA")


def _simbolo(ticker: str) -> str:
    return IBOV_YAHOO if ticker == IBOV else f"{ticker}.SA"


def _salvar(db: Session, ticker: str, df: pd.DataFrame) -> None:
    registro = db.get(HistoricoDiario, ticker)
    if registro is None:
        registro = HistoricoDiario(ticker=ticker)
        db.add(registro)
    datas = [d.strftime("%Y-%m-%d") for d in df.index]
    registro.dados_json = json.dumps({
        "datas": datas,
        "fechamentos": [round(float(v), 4) for v in df["fechamento"]],
        "volumes": [int(v) if v == v else 0 for v in df["volume"]],
    })
    registro.inicio, registro.fim = datas[0], datas[-1]
    registro.updated_at = datetime.utcnow()


def universo(db: Session) -> list[str]:
    tickers = [t for (t,) in db.query(ScreenerEntry.ticker).all()]
    return sorted(set(tickers or IBOVESPA_TICKERS))


async def atualizar(db: Session) -> None:
    global _status
    simbolos = [_simbolo(t) for t in universo(db)] + [IBOV_YAHOO]
    _status = {
        "running": True, "started_at": datetime.utcnow().isoformat(), "finished_at": None,
        "processed": 0, "total": len(simbolos), "errors": 0,
    }
    loop = asyncio.get_event_loop()
    try:
        for i in range(0, len(simbolos), LOTE_DOWNLOAD):
            lote = simbolos[i : i + LOTE_DOWNLOAD]
            try:
                series = await loop.run_in_executor(None, lambda: _baixar(lote, period=PERIODO_DOWNLOAD))
            except Exception:
                series = {}
            for s in lote:
                if s in series:
                    _salvar(db, _ticker(s), series[s])
                else:
                    _status["errors"] += 1
                _status["processed"] += 1
            db.commit()
    finally:
        _memo["chave"] = None
        _status["running"] = False
        _status["finished_at"] = datetime.utcnow().isoformat()


def versao(db: Session) -> tuple:
    return tuple(db.query(func.count(HistoricoDiario.ticker), func.max(HistoricoDiario.updated_at)).one())


def carregar(db: Session) -> dict[str, pd.DataFrame]:
    chave = versao(db)
    if _memo["chave"] != chave:
        series = {}
        for r in db.query(HistoricoDiario).all():
            d = json.loads(r.dados_json or "{}")
            if d.get("datas"):
                series[r.ticker] = pd.DataFrame(
                    {"fechamento": d["fechamentos"], "volume": d["volumes"]}, index=pd.to_datetime(d["datas"])
                )
        _memo.update(chave=chave, series=series)
    return _memo["series"]


# ---------------------------------------------------------------- simulação


def retornos_log(fechamentos: np.ndarray) -> np.ndarray:
    r = np.diff(np.log(fechamentos))
    return r[(r > LOG_MIN) & (r < LOG_MAX)]


def ewma(r: np.ndarray, lam: float = LAMBDA) -> tuple[np.ndarray, float]:
    """Volatilidade prevista para cada dia (com dados até a véspera) e a de amanhã."""
    var = float(np.var(r[: min(len(r), 60)])) or 1e-6
    sig = np.empty(len(r))
    for t, x in enumerate(r):
        sig[t] = math.sqrt(var)
        var = lam * var + (1 - lam) * x * x
    piso = max(float(np.median(sig)) * 0.2, 1e-4)
    return np.maximum(sig, piso), max(math.sqrt(var), piso)


def base_simulacao(r: np.ndarray, vol_recente: bool) -> np.ndarray:
    if not vol_recente:
        return r
    sig, agora = ewma(r)
    return r / sig * agora


def caminhos(base: np.ndarray, horizonte: int, simulacoes: int, rng: np.random.Generator) -> np.ndarray:
    """Retorno acumulado em log de cada futuro, dia a dia (simulações × horizonte)."""
    n = len(base)
    idx = monte_carlo.sortear_anos(rng, n, simulacoes, horizonte, bloco=BLOCO_MEDIO)
    erro = base.std(ddof=1) / math.sqrt(n)
    desloc = rng.standard_t(n - 1, size=simulacoes) * erro
    return np.cumsum(base[idx] + desloc[:, None], axis=1)


def _pct(v: float) -> float:
    return round(float(v) * 100, 2)


def resumir(acum: np.ndarray, alvo: float, stop: float, trade: Trade | None = None) -> dict:
    final = np.expm1(acum[:, -1])
    q = np.percentile(final, PERCENTIS)
    la, ls = math.log1p(alvo / 100), math.log1p(-stop / 100)
    toca_a, toca_s = acum >= la, acum <= ls
    inf = acum.shape[1] + 1
    ta = np.where(toca_a.any(axis=1), toca_a.argmax(axis=1), inf)
    ts = np.where(toca_s.any(axis=1), toca_s.argmax(axis=1), inf)
    return {
        **{f"p{p}": _pct(v) for p, v in zip(PERCENTIS, q)},
        "media": _pct(final.mean()),
        "desvio": _pct(final.std()),
        "prob_alta": _pct((final > 0).mean()),
        "prob_acima_alvo": _pct((final >= alvo / 100).mean()),
        "prob_abaixo_stop": _pct((final <= -stop / 100).mean()),
        "prob_tocar_alvo": _pct(toca_a.any(axis=1).mean()),
        "prob_tocar_stop": _pct(toca_s.any(axis=1).mean()),
        "prob_alvo_antes_stop": _pct((ta < ts).mean()),
        **(resumir_trade(final, trade) if trade else {}),
    }


def _ate(df: pd.DataFrame, data_base: date | None) -> pd.DataFrame:
    return df if data_base is None else df[df.index <= pd.Timestamp(data_base)]


def _rng(semente: int, ticker: str) -> np.random.Generator:
    return np.random.default_rng([semente, zlib.crc32(ticker.encode())])


def data_alvo(base: pd.Timestamp, horizonte: int) -> str:
    """Data aproximada do fim do período (dias úteis, sem os feriados da B3)."""
    return str(np.busday_offset(base.date(), horizonte, roll="forward"))


def simular_acao(
    df: pd.DataFrame, horizonte: int, anos: float, vol_recente: bool, alvo: float, stop: float,
    semente: int, ticker: str, simulacoes: int = SIMULACOES, trade: Trade | None = None,
) -> dict | None:
    df = df.iloc[-int(anos * 252) - 1 :]
    fech = df["fechamento"].to_numpy(float)
    r = retornos_log(fech)
    if len(r) < MIN_DIAS:
        return None
    base = base_simulacao(r, vol_recente)
    acum = caminhos(base, horizonte, simulacoes, _rng(semente, ticker))
    ult = df.iloc[-DIAS_VOLUME:]
    sig_hist = float(r.std(ddof=1))
    _, sig_agora = ewma(r)

    def ret(dias: int) -> float | None:
        return _pct(fech[-1] / fech[-1 - dias] - 1) if len(fech) > dias else None

    return {
        "ticker": ticker,
        "data_base": df.index[-1].strftime("%Y-%m-%d"),
        "data_alvo": data_alvo(df.index[-1], horizonte),
        "preco_base": round(float(fech[-1]), 2),
        "dias_historico": len(r),
        "volume_medio": round(float((ult["fechamento"] * ult["volume"]).mean()), 0),
        "retorno_1m": ret(21),
        "retorno_3m": ret(63),
        "vol_anual_historica": _pct(sig_hist * math.sqrt(252)),
        "vol_anual_recente": _pct(sig_agora * math.sqrt(252)),
        **resumir(acum, alvo, stop, trade),
    }


def ranking(
    db: Session, horizonte: int = 21, anos: float = 2, vol_recente: bool = True, alvo: float = 5,
    stop: float = 5, semente: int = 0, data_base: date | None = None, trade: Trade | None = None,
) -> list[dict]:
    series = carregar(db)
    chave = (versao(db), horizonte, anos, vol_recente, alvo, stop, semente, data_base,
             astuple(trade) if trade else None)
    if chave in _cache:
        return _cache[chave]
    telas = {e.ticker: e for e in db.query(ScreenerEntry).all()}
    referencia = data_base or max((df.index[-1].date() for df in series.values()), default=date.today())
    itens = []
    for ticker, df in series.items():
        if ticker == IBOV:
            continue
        df = _ate(df, data_base)
        # Ação sem negócio nas últimas duas semanas antes da data base (deslistada ou suspensa)
        if df.empty or referencia - df.index[-1].date() > timedelta(days=14):
            continue
        res = simular_acao(df, horizonte, anos, vol_recente, alvo, stop, semente, ticker, trade=trade)
        if res is None:
            continue
        e = telas.get(ticker)
        res |= {
            "company_name": e.company_name if e else None,
            "setor": setor_de(e) if e else None,
            "pl": e.pl if e else None,
            "dy_esperado": dy_base(e) if e else None,
            "aprovado_graham": bool(e.aprovado_graham) if e else False,
        }
        itens.append(res)
    if len(_cache) > 20:
        _cache.clear()
    _cache[chave] = itens
    return itens


def detalhe(
    db: Session, ticker: str, horizonte: int = 21, anos: float = 2, vol_recente: bool = True,
    semente: int = 0, data_base: date | None = None, dias_passados: int = 63,
) -> dict | None:
    """Leque dia a dia (percentis do preço) e os últimos pregões, para o gráfico da ação."""
    series = carregar(db)
    if ticker not in series:
        return None
    df = _ate(series[ticker], data_base).iloc[-int(anos * 252) - 1 :]
    fech = df["fechamento"].to_numpy(float)
    r = retornos_log(fech)
    if len(r) < MIN_DIAS:
        return None
    acum = caminhos(base_simulacao(r, vol_recente), horizonte, SIMULACOES, _rng(semente, ticker))
    precos = fech[-1] * np.exp(acum)
    q = np.percentile(precos, PERCENTIS, axis=0)
    datas = pd.bdate_range(df.index[-1], periods=horizonte + 1)[1:]
    ordem = np.argsort(precos[:, -1])
    escolhidos = ordem[np.linspace(0, SIMULACOES - 1, CAMINHOS_EXEMPLO).astype(int)]
    # Depois da data base, o que de fato aconteceu (quando a data base é no passado)
    depois = series[ticker][series[ticker].index > df.index[-1]].iloc[:horizonte]
    return {
        "ticker": ticker,
        "preco_base": round(float(fech[-1]), 2),
        "passado": [
            {"data": d.strftime("%Y-%m-%d"), "preco": round(float(v), 2)}
            for d, v in zip(df.index[-dias_passados:], fech[-dias_passados:])
        ],
        "futuro": [
            {"dia": k + 1, "data": datas[k].strftime("%Y-%m-%d"),
             **{f"p{p}": round(float(q[i, k]), 2) for i, p in enumerate(PERCENTIS)}}
            for k in range(horizonte)
        ],
        "caminhos": [[round(float(x), 2) for x in precos[i]] for i in escolhidos],
        "realizado": [
            {"data": d.strftime("%Y-%m-%d"), "preco": round(float(v), 2)}
            for d, v in zip(depois.index, depois["fechamento"])
        ],
    }


# ---------------------------------------------------------------- avaliação

FAIXAS = [("< 5%", 0, 5), ("5–25%", 5, 25), ("25–50%", 25, 50), ("50–75%", 50, 75), ("75–95%", 75, 95), ("> 95%", 95, 100)]


def _percentil_real(p: dict, retorno: float) -> float:
    """Onde o retorno real caiu na distribuição simulada (0–100), interpolando entre os percentis."""
    xs = [p[f"p{k}"] for k in PERCENTIS]
    if retorno < xs[0]:
        return 2.5
    if retorno > xs[-1]:
        return 97.5
    return float(np.interp(retorno, xs, PERCENTIS))


def _faixa(pc: float) -> str:
    return next(nome for nome, de, ate in FAIXAS if pc < ate or ate == 100)


def realizado(df: pd.DataFrame, data_base: str, horizonte: int) -> dict | None:
    """Retorno total de `data_base` até `horizonte` pregões depois (ou até hoje, se não chegou)."""
    base = pd.Timestamp(data_base)
    antes = np.flatnonzero(df.index <= base)
    if not len(antes):
        return None
    i = int(antes[-1])
    fech = df["fechamento"].to_numpy(float)
    fim = min(i + horizonte, len(fech) - 1)
    if fim <= i:
        return None
    caminho = fech[i + 1 : fim + 1] / fech[i] - 1
    return {
        "retorno": float(fech[fim] / fech[i] - 1) * 100,
        "maximo": float(caminho.max()) * 100,
        "minimo": float(caminho.min()) * 100,
        "dias": fim - i,
        "completo": fim == i + horizonte,
        "data_fim": df.index[fim].strftime("%Y-%m-%d"),
    }


def _trade_real(p: dict, retorno_pct: float) -> dict:
    """Lucro, imposto e líquido em R$ que o trade do CSV teria dado (cada ação sozinha)."""
    if not p.get("valor"):
        return {}
    t = Trade(p["valor"], p.get("outras_vendas") or 0.0,
              p["custo_pct"] if p.get("custo_pct") is not None else Trade.custo_pct, p.get("corretagem") or 0.0)
    r = resultado_trade(np.array([retorno_pct / 100]), t)
    return {k + "_real": round(float(v[0]), 2) for k, v in r.items() if k != "custos"}


def avaliar_linhas(previsoes: list[dict], series: dict[str, pd.DataFrame]) -> list[dict]:
    linhas = []
    for p in previsoes:
        df = series.get(p["ticker"])
        r = realizado(df, p["data_base"], int(p["horizonte"])) if df is not None else None
        if r is None:
            linhas.append({**p, "sem_dado": True})
            continue
        pc = _percentil_real(p, r["retorno"])
        alvo, stop = p.get("alvo"), p.get("stop")
        linhas.append({
            **p,
            "sem_dado": False,
            "retorno_real": round(r["retorno"], 2),
            "maximo_real": round(r["maximo"], 2),
            "minimo_real": round(r["minimo"], 2),
            "dias": r["dias"],
            "completo": r["completo"],
            "data_fim": r["data_fim"],
            "percentil_real": round(pc, 1),
            "faixa": _faixa(pc),
            "dentro_90": p["p5"] <= r["retorno"] <= p["p95"],
            "dentro_50": p["p25"] <= r["retorno"] <= p["p75"],
            "subiu": r["retorno"] > 0,
            "tocou_alvo": None if alvo is None else r["maximo"] >= alvo,
            "tocou_stop": None if stop is None else r["minimo"] <= -stop,
            **_trade_real(p, r["retorno"]),
        })
    return linhas


def _media(v: list[float]) -> float | None:
    return round(float(np.mean(v)), 2) if v else None


def _spearman(a: list[float], b: list[float]) -> float | None:
    if len(a) < 5:
        return None
    ra, rb = pd.Series(a).rank(), pd.Series(b).rank()
    c = ra.corr(rb)
    return None if c != c else round(float(c), 3)


def resumo(linhas: list[dict], top: int = 20, ibov: float | None = None) -> dict:
    ok = [l for l in linhas if not l["sem_dado"]]
    completas = [l for l in ok if l["completo"]]
    usar = completas or ok
    n = len(usar)
    if not n:
        return {"n": 0, "completas": 0, "sem_dado": len(linhas) - len(ok)}

    def pct(cond) -> float:
        return round(100 * sum(1 for l in usar if cond(l)) / n, 2)

    probs = [l["prob_alta"] / 100 for l in usar]
    subiu = [1.0 if l["subiu"] else 0.0 for l in usar]
    brier = float(np.mean([(p - s) ** 2 for p, s in zip(probs, subiu)]))
    taxa = float(np.mean(subiu))
    calib = []
    for de, ate in ((0, 40), (40, 50), (50, 60), (60, 101)):
        grupo = [l for l in usar if de <= l["prob_alta"] < ate]
        if grupo:
            calib.append({
                "faixa": f"{de}–{min(ate, 100)}%", "n": len(grupo),
                "prob_media": _media([l["prob_alta"] for l in grupo]),
                "subiram": round(100 * sum(l["subiu"] for l in grupo) / len(grupo), 2),
            })
    esperado = {nome: ate - de for nome, de, ate in FAIXAS}
    faixas = [
        {"faixa": nome, "esperado": esperado[nome], "observado": pct(lambda l, nome=nome: l["faixa"] == nome)}
        for nome, _, _ in FAIXAS
    ]
    ordenadas = sorted(usar, key=lambda l: l.get("posicao") or 10**9)
    com_alvo = [l for l in usar if l.get("tocou_alvo") is not None and l.get("prob_tocar_alvo") is not None]
    return {
        "n": n,
        "completas": len(completas),
        "sem_dado": len(linhas) - len(ok),
        "dentro_90": pct(lambda l: l["dentro_90"]),
        "dentro_50": pct(lambda l: l["dentro_50"]),
        "acima_mediana": pct(lambda l: l["retorno_real"] > l["p50"]),
        "acerto_direcao": pct(lambda l: (l["prob_alta"] >= 50) == l["subiu"]),
        "prob_alta_media": round(float(np.mean(probs)) * 100, 2),
        "subiram": round(taxa * 100, 2),
        "brier": round(brier, 4),
        "brier_moeda": 0.25,
        "brier_taxa_real": round(taxa * (1 - taxa), 4),
        "prob_tocar_alvo_media": _media([l["prob_tocar_alvo"] for l in com_alvo]),
        "tocaram_alvo": round(100 * sum(l["tocou_alvo"] for l in com_alvo) / len(com_alvo), 2) if com_alvo else None,
        "retorno_medio": _media([l["retorno_real"] for l in usar]),
        "retorno_previsto_medio": _media([l["p50"] for l in usar]),
        "top": min(top, n),
        "retorno_top": _media([l["retorno_real"] for l in ordenadas[:top]]),
        "retorno_ibov": None if ibov is None else round(ibov, 2),
        "correlacao_ranking": _spearman([l["p50"] for l in usar], [l["retorno_real"] for l in usar]),
        "calibracao": calib,
        "faixas": faixas,
    }


def _ibov(series: dict[str, pd.DataFrame], data_base: str, horizonte: int) -> float | None:
    df = series.get(IBOV)
    r = realizado(df, data_base, horizonte) if df is not None else None
    return r["retorno"] if r else None


def avaliar(db: Session, previsoes: list[dict], top: int = 20) -> dict:
    """Compara as previsões baixadas com o que aconteceu, com cotações atualizadas do Yahoo."""
    tickers = sorted({p["ticker"] for p in previsoes})
    inicio = min(date.fromisoformat(p["data_base"]) for p in previsoes) - timedelta(days=10)
    try:
        novas = _baixar([_simbolo(t) for t in tickers] + [IBOV_YAHOO], start=inicio.isoformat())
        series = {_ticker(s): df for s, df in novas.items()}
        fonte = "Yahoo (agora)"
    except Exception:
        series = {}
        fonte = "cache"
    # O que não veio agora sai do cache da aba
    cache = carregar(db)
    for t in tickers + [IBOV]:
        if t not in series and t in cache:
            series[t] = cache[t]

    linhas = avaliar_linhas(previsoes, series)
    bases = sorted({(p["data_base"], int(p["horizonte"])) for p in previsoes})
    data_base, horizonte = bases[-1]
    return {
        "data_base": data_base,
        "horizonte": horizonte,
        "fonte": fonte,
        "resumo": resumo(linhas, top, _ibov(series, data_base, horizonte)),
        "linhas": linhas,
    }


# ---------------------------------------------------------------- teste no passado


def teste_passado(
    db: Session, meses: int = 12, horizonte: int = 21, anos: float = 2, vol_recente: bool = True,
    alvo: float = 5, stop: float = 5, volume_minimo: float = 1_000_000, top: int = 20, semente: int = 0,
) -> dict:
    """
    Para cada um dos últimos `meses` períodos de `horizonte` pregões: simula todas as ações líquidas
    só com os dados até o início do período, ranqueia pela mediana e confere o que aconteceu.
    """
    series = carregar(db)
    chave = ("teste", versao(db), meses, horizonte, anos, vol_recente, alvo, stop, volume_minimo, top, semente)
    if chave in _cache:
        return _cache[chave]  # type: ignore[return-value]
    ref = series.get(IBOV)
    if ref is None:
        ref = max(series.values(), key=len) if series else None
    if ref is None or len(ref) < horizonte * (meses + 1) + MIN_DIAS:
        return {"periodos": [], "geral": {"n": 0}}

    periodos, todas = [], []
    for k in range(meses, 0, -1):
        base = ref.index[-1 - k * horizonte]
        previsoes = []
        for ticker, df in series.items():
            if ticker == IBOV:
                continue
            ate = df[df.index <= base]
            if ate.empty or (base - ate.index[-1]).days > 14:
                continue
            ult = ate.iloc[-DIAS_VOLUME:]
            if float((ult["fechamento"] * ult["volume"]).mean()) < volume_minimo:
                continue
            res = simular_acao(ate, horizonte, anos, vol_recente, alvo, stop, semente, ticker, SIMULACOES_TESTE)
            if res is None:
                continue
            previsoes.append({**res, "data_base": base.strftime("%Y-%m-%d"), "horizonte": horizonte,
                              "alvo": alvo, "stop": stop})
        previsoes.sort(key=lambda p: -p["p50"])
        for i, p in enumerate(previsoes):
            p["posicao"] = i + 1
        linhas = avaliar_linhas(previsoes, series)
        r = resumo(linhas, top, _ibov(series, base.strftime("%Y-%m-%d"), horizonte))
        periodos.append({"data_base": base.strftime("%Y-%m-%d"), **{c: r.get(c) for c in (
            "n", "dentro_90", "dentro_50", "acerto_direcao", "prob_alta_media", "subiram", "retorno_medio",
            "retorno_top", "retorno_ibov", "correlacao_ranking")}})
        todas.extend(l for l in linhas if not l["sem_dado"])

    geral = resumo(todas, top)
    # "Top N" no geral = média dos períodos (cada mês com suas N primeiras)
    tops = [p["retorno_top"] for p in periodos if p["retorno_top"] is not None]
    geral["retorno_top"] = _media(tops)
    geral["retorno_medio"] = _media([p["retorno_medio"] for p in periodos if p["retorno_medio"] is not None])
    geral["retorno_ibov"] = _media([p["retorno_ibov"] for p in periodos if p["retorno_ibov"] is not None])
    geral["meses_top_ganhou_media"] = sum(
        1 for p in periodos if p["retorno_top"] is not None and p["retorno_top"] > (p["retorno_medio"] or 0)
    )
    resultado = {"periodos": periodos, "geral": geral}
    _cache[chave] = resultado  # type: ignore[assignment]
    return resultado
