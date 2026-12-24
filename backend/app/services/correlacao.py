"""
Correlação entre setores da B3.

1. Baixa o histórico diário (ajustado por proventos e desdobramentos) de todas as ações de
   `setores.SETORES` e do Ibovespa, desde o início disponível no Yahoo, e guarda no SQLite.
2. Monta um índice por setor: média simples dos retornos diários das ações do setor que
   tinham cotação naquele dia (cada ação entra no índice a partir da data em que passa a ter cotação;
   trechos com o preço parado e saltos impossíveis, erros de dado do Yahoo, ficam de fora).
3. Agrega os retornos por dia, semana ou mês e compara o setor base com cada outro setor:
   - correlação (Pearson, de −1 a +1);
   - beta: quanto o outro setor anda, em média, quando o base anda 1% (cov / var do base);
   - média do outro setor nos períodos em que o base subiu e nos que caiu;
   - % das vezes em que os dois andaram na mesma direção;
   - correlação sem o efeito do mercado: correlação dos restos de cada setor depois de tirar
     a parte explicada pelo Ibovespa (mostra se a relação é própria dos setores ou só "a bolsa toda");
   - correlação defasada: o base num período contra o outro setor no período seguinte.
"""

import asyncio
import json
from datetime import datetime

import numpy as np
import pandas as pd
import yfinance as yf
from sqlalchemy.orm import Session

from app.models.stock import HistoricoPreco
from app.services.setores import IBOVESPA_YAHOO, SETORES, todos_os_tickers

IBOVESPA = "Ibovespa"

FREQUENCIAS = {"diaria": None, "semanal": "W-FRI", "mensal": "ME"}
# Janela da correlação móvel (≈ 1 ano; no mensal, 3 anos para ter pontos suficientes)
JANELA_MOVEL = {"diaria": 252, "semanal": 52, "mensal": 36}
MIN_PERIODOS = {"diaria": 120, "semanal": 52, "mensal": 24}

# Retornos diários fora desta faixa são tratados como erro de dado do Yahoo
RETORNO_MIN = -0.8
RETORNO_MAX = 1.0

# Trechos de ~1 mês com mais da metade dos dias sem variação de preço são ignorados
JANELA_PARADO = 21
MAX_DIAS_PARADO = 0.5

LOTE_DOWNLOAD = 25

_status: dict = {
    "running": False,
    "started_at": None,
    "finished_at": None,
    "processed": 0,
    "total": 0,
    "errors": 0,
}

# Retornos diários por setor, recalculados quando o cache de preços muda
_memo: dict = {"chave": None, "retornos": None, "composicao": None, "contagem": None}


def get_status() -> dict:
    return dict(_status)


# ---------------------------------------------------------------- download e cache


def _baixar_lote(simbolos: list[str]) -> dict[str, pd.Series]:
    dados = yf.download(
        simbolos,
        period="max",
        interval="1d",
        auto_adjust=True,
        progress=False,
        threads=True,
        group_by="column",
    )
    if dados is None or dados.empty:
        return {}
    fechamentos = dados["Close"]
    if isinstance(fechamentos, pd.Series):
        fechamentos = fechamentos.to_frame(simbolos[0])
    resultado: dict[str, pd.Series] = {}
    for simbolo in fechamentos.columns:
        serie = fechamentos[simbolo].dropna()
        serie = serie[serie > 0]
        if not serie.empty:
            resultado[str(simbolo)] = serie
    return resultado


def _salvar(db: Session, ticker: str, serie: pd.Series) -> None:
    indice = serie.index.tz_localize(None) if serie.index.tz is not None else serie.index
    fechamentos = {d.strftime("%Y-%m-%d"): round(float(v), 6) for d, v in zip(indice, serie.values)}
    registro = db.get(HistoricoPreco, ticker)
    if registro is None:
        registro = HistoricoPreco(ticker=ticker)
        db.add(registro)
    registro.fechamentos_json = json.dumps(fechamentos)
    registro.inicio = min(fechamentos)
    registro.updated_at = datetime.utcnow()


async def atualizar_historicos(db: Session) -> None:
    global _status
    tickers = todos_os_tickers()
    simbolos = [f"{t}.SA" for t in tickers] + [IBOVESPA_YAHOO]
    _status = {
        "running": True,
        "started_at": datetime.utcnow().isoformat(),
        "finished_at": None,
        "processed": 0,
        "total": len(simbolos),
        "errors": 0,
    }
    loop = asyncio.get_event_loop()
    try:
        for i in range(0, len(simbolos), LOTE_DOWNLOAD):
            lote = simbolos[i : i + LOTE_DOWNLOAD]
            try:
                series = await loop.run_in_executor(None, _baixar_lote, lote)
            except Exception:
                series = {}
            for simbolo in lote:
                serie = series.get(simbolo)
                if serie is None:
                    _status["errors"] += 1
                else:
                    ticker = IBOVESPA if simbolo == IBOVESPA_YAHOO else simbolo.removesuffix(".SA")
                    _salvar(db, ticker, serie)
                _status["processed"] += 1
            db.commit()
    finally:
        _memo["chave"] = None
        _status["running"] = False
        _status["finished_at"] = datetime.utcnow().isoformat()


def ultima_atualizacao(db: Session) -> datetime | None:
    from sqlalchemy import func

    return db.query(func.max(HistoricoPreco.updated_at)).scalar()


def _carregar_fechamentos(db: Session) -> dict[str, pd.Series]:
    series: dict[str, pd.Series] = {}
    for registro in db.query(HistoricoPreco).all():
        dados = json.loads(registro.fechamentos_json or "{}")
        if dados:
            serie = pd.Series(dados, dtype=float)
            serie.index = pd.to_datetime(serie.index)
            series[registro.ticker] = serie.sort_index()
    return series


# ---------------------------------------------------------------- índices setoriais


def retornos_diarios(fechamentos: pd.Series) -> pd.Series:
    retornos = fechamentos.sort_index().pct_change(fill_method=None).dropna()
    # Preço parado por semanas = ação sem negócio ou ticker antigo que o Yahoo repete sem mudar
    # (ex.: PCAR3 antes de 2021, SUZB3 antes de 2019). Esses dias saem da conta.
    parado = (retornos == 0).astype(float).rolling(JANELA_PARADO, center=True, min_periods=1).mean()
    retornos = retornos[parado <= MAX_DIAS_PARADO]
    return retornos[(retornos > RETORNO_MIN) & (retornos < RETORNO_MAX)]


def indices_setoriais(
    fechamentos: dict[str, pd.Series],
    setores: dict[str, list[str]] = SETORES,
) -> tuple[pd.DataFrame, list[dict], pd.DataFrame]:
    """Retornos diários de cada setor (média simples das ações com cotação no dia) e do Ibovespa,
    a composição de cada setor e quantas ações entraram na média em cada dia."""
    colunas: dict[str, pd.Series] = {}
    contagem: dict[str, pd.Series] = {}
    composicao: list[dict] = []
    for setor, tickers in setores.items():
        com_dado = [t for t in tickers if t in fechamentos and len(fechamentos[t]) > 1]
        if not com_dado:
            composicao.append({"setor": setor, "tickers": [], "sem_dado": tickers, "inicio": None})
            continue
        membros = pd.DataFrame({t: retornos_diarios(fechamentos[t]) for t in com_dado})
        indice = membros.mean(axis=1, skipna=True).dropna()
        colunas[setor] = indice
        contagem[setor] = membros.notna().sum(axis=1).reindex(indice.index)
        composicao.append(
            {
                "setor": setor,
                "tickers": com_dado,
                "sem_dado": [t for t in tickers if t not in com_dado],
                "inicio": indice.index.min().strftime("%Y-%m-%d") if not indice.empty else None,
            }
        )
    if IBOVESPA in fechamentos:
        colunas[IBOVESPA] = retornos_diarios(fechamentos[IBOVESPA])
    return pd.DataFrame(colunas).sort_index(), composicao, pd.DataFrame(contagem).sort_index()


def agregar(retornos: pd.DataFrame, frequencia: str, anos: float | None = None) -> pd.DataFrame:
    """Recorta os últimos `anos` e compõe os retornos diários em semanas ou meses."""
    if frequencia not in FREQUENCIAS:
        raise ValueError(f"frequência inválida: {frequencia}")
    df = retornos
    if anos and not df.empty:
        inicio = df.index.max() - pd.DateOffset(years=anos)
        df = df[df.index > inicio]
    regra = FREQUENCIAS[frequencia]
    if regra is None:
        return df
    # min_count=1: período sem nenhum pregão do setor fica vazio, e não com retorno zero
    return np.expm1(np.log1p(df).resample(regra).sum(min_count=1))


# ---------------------------------------------------------------- estatísticas


def _residuos(y: pd.Series, mercado: pd.Series) -> pd.Series:
    beta = np.cov(y, mercado, ddof=1)[0, 1] / np.var(mercado, ddof=1)
    return (y - y.mean()) - beta * (mercado - mercado.mean())


def _corr(a: pd.Series, b: pd.Series) -> float | None:
    if len(a) < 3 or a.std() == 0 or b.std() == 0:
        return None
    return float(np.corrcoef(a, b)[0, 1])


def _r(valor: float | None, casas: int = 4) -> float | None:
    return None if valor is None or not np.isfinite(valor) else round(float(valor), casas)


def comparar(df: pd.DataFrame, base: str, alvo: str, min_periodos: int = 3) -> dict | None:
    par = df[[base, alvo]].dropna()
    if len(par) < min_periodos:
        return None
    a, b = par[base], par[alvo]
    var_a = a.var()
    correlacao = _corr(a, b)
    beta = float(a.cov(b) / var_a) if var_a > 0 else None

    sobe, cai = par[a > 0], par[a < 0]
    movimentos = par[(a != 0) & (b != 0)]
    mesma_direcao = (
        float((np.sign(movimentos[base]) == np.sign(movimentos[alvo])).mean() * 100)
        if not movimentos.empty
        else None
    )

    corr_sem_mercado = None
    if IBOVESPA in df.columns and IBOVESPA not in (base, alvo):
        trio = df[[base, alvo, IBOVESPA]].dropna()
        if len(trio) >= min_periodos and trio[IBOVESPA].var() > 0:
            corr_sem_mercado = _corr(
                _residuos(trio[base], trio[IBOVESPA]), _residuos(trio[alvo], trio[IBOVESPA])
            )

    defasado = pd.concat([df[base], df[alvo].shift(-1)], axis=1).dropna()
    corr_defasada = _corr(defasado.iloc[:, 0], defasado.iloc[:, 1]) if len(defasado) >= min_periodos else None

    return {
        "setor": alvo,
        "correlacao": _r(correlacao),
        "beta": _r(beta),
        "r2": _r(correlacao**2 if correlacao is not None else None),
        "media_quando_sobe": _r(sobe[alvo].mean() * 100 if not sobe.empty else None, 3),
        "media_quando_cai": _r(cai[alvo].mean() * 100 if not cai.empty else None, 3),
        "media_base_sobe": _r(sobe[base].mean() * 100 if not sobe.empty else None, 3),
        "media_base_cai": _r(cai[base].mean() * 100 if not cai.empty else None, 3),
        "mesma_direcao": _r(mesma_direcao, 2),
        "correlacao_sem_mercado": _r(corr_sem_mercado),
        "correlacao_defasada": _r(corr_defasada),
        "periodos": int(len(par)),
        "inicio": par.index.min().strftime("%Y-%m-%d"),
        "fim": par.index.max().strftime("%Y-%m-%d"),
    }


def analisar_base(df: pd.DataFrame, base: str, frequencia: str) -> list[dict]:
    if base not in df.columns:
        return []
    resultados = []
    for alvo in df.columns:
        if alvo == base:
            continue
        r = comparar(df, base, alvo, MIN_PERIODOS[frequencia])
        if r is not None:
            resultados.append(r)
    return sorted(resultados, key=lambda r: -(r["correlacao"] if r["correlacao"] is not None else -2))


def matriz(df: pd.DataFrame, frequencia: str) -> dict:
    corr = df.corr(min_periods=MIN_PERIODOS[frequencia])
    nomes = list(corr.columns)
    valores = [[_r(corr.loc[l, c], 3) if pd.notna(corr.loc[l, c]) else None for c in nomes] for l in nomes]
    return {"setores": nomes, "valores": valores}


def detalhe_par(df: pd.DataFrame, base: str, alvo: str, frequencia: str, max_pontos: int = 1500) -> dict:
    par = df[[base, alvo]].dropna()
    janela = JANELA_MOVEL[frequencia]
    movel = par[base].rolling(janela, min_periods=janela).corr(par[alvo]).dropna()
    # Um ponto por mês basta para o gráfico
    movel = movel.groupby(movel.index.to_period("M")).last()
    a, b = par[base], par[alvo]
    beta = float(a.cov(b) / a.var()) if len(par) > 2 and a.var() > 0 else None
    alfa = float(b.mean() - beta * a.mean()) if beta is not None else None
    pontos = par.tail(max_pontos)
    return {
        "base": base,
        "alvo": alvo,
        "frequencia": frequencia,
        "janela_movel": janela,
        "beta": _r(beta),
        "alfa": _r(alfa * 100 if alfa is not None else None),
        "movel": [{"data": str(p), "correlacao": _r(v, 3)} for p, v in movel.items()],
        "pontos": [
            {"data": d.strftime("%Y-%m-%d"), "x": _r(x * 100, 3), "y": _r(y * 100, 3)}
            for d, x, y in zip(pontos.index, pontos[base], pontos[alvo])
        ],
    }


# ---------------------------------------------------------------- acesso com cache em memória


def dados(db: Session) -> tuple[pd.DataFrame, list[dict]]:
    chave = ultima_atualizacao(db)
    if _memo["chave"] != chave or _memo["retornos"] is None:
        retornos, composicao, contagem = indices_setoriais(_carregar_fechamentos(db))
        _memo.update({"chave": chave, "retornos": retornos, "composicao": composicao, "contagem": contagem})
    return _memo["retornos"], _memo["composicao"]


def contagem(db: Session) -> pd.DataFrame:
    """Quantas ações compõem o índice de cada setor em cada dia."""
    dados(db)
    return _memo["contagem"]
