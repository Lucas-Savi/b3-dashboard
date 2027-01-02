"""
Experiências de Graham ("O Investidor Inteligente", ed. 1973): oito critérios simples de escolha,
cada um usado para montar uma carteira de 30 ações comprada no fim de junho e avaliada depois.
Graham comprou em 30/06/1968 e reavaliou em 30/06/1971. Aqui a mesma experiência é repetida em
todo fim de junho em que há dados, nas ações da B3:

1. P/L baixo (lucro do último ano)             5. Posição financeira forte
2. Dividend yield alto                          6. Preço baixo em R$ por ação
3. Histórico de dividendos muito longo          7. Preço baixo em relação ao máximo anterior
4. Empresa muito grande (nº de ações)           8. Alta qualidade (lucros e dividendos estáveis)

Dados: cotações, proventos e desdobramentos mensais do Yahoo (desde 2000; proventos a partir de
2005–2010) e DFPs da CVM (desde 2009, publicadas até março: a carteira de junho usa o ano anterior).

Universo de cada ano: ações com cotação no mês e volume financeiro médio ≥ `volume_minimo` nos três
meses anteriores, uma classe por empresa (4 letras, a mais negociada). Carteiras de pesos iguais,
retorno total (com proventos). Se a ação some do Yahoo no meio do prazo, conta até a última cotação.
Comparação: todas as ações do universo com peso igual, Ibovespa e carteiras sorteadas ao acaso.

Viés de sobrevivência: o Yahoo só tem as ações listadas hoje; empresas que quebraram ou fecharam o
capital não entram em nenhum critério nem no universo.
"""

import asyncio
import json
import math
from datetime import datetime

import numpy as np
import pandas as pd
import yfinance as yf
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.stock import CvmDemonstrativo, HistoricoMensal, ScreenerEntry
from app.services import cvm
from app.services.screener import IBOVESPA_TICKERS
from app.services.setores import todos_os_tickers

IBOV = "IBOV"
IBOV_YAHOO = "^BVSP"
LOTE_DOWNLOAD = 20
MES_FORMACAO = 6  # fim de junho, como Graham
RETORNO_DIARIO_MIN = -0.8
RETORNO_DIARIO_MAX = 1.0
MESES_HISTORIA_MAXIMO = 36  # critério 7: pelo menos 3 anos de cotação antes
ANOS_QUALIDADE = 10
MIN_ANOS_QUALIDADE = 5
SORTEIOS = 2000
DY_MAXIMO = 15.0  # critério 2: DY acima disso é provento extraordinário
ANOS_RECORRENCIA = 5  # critério 2: pagou em todos os últimos 5 anos menos um, no máximo
MIN_ANOS_RECORRENCIA = 3
FRACAO_UNIVERSO = 3
MIN_ACOES = 5

CRITERIOS = [
    {
        "id": "pl_baixo", "numero": 1, "nome": "P/L baixo",
        "livro": "Um múltiplo baixo dos lucros recentes",
        "regra": "Menor P/L = valor de mercado ÷ lucro dos controladores do último ano (DFP da CVM). Só lucro positivo.",
    },
    {
        "id": "dy_alto", "numero": 2, "nome": "Dividend yield alto",
        "livro": "Uma taxa de dividendos muito alta",
        "regra": "Maior DY = proventos dos últimos 12 meses ÷ preço (Yahoo), até 15%, só de quem pagou provento em pelo menos 4 dos últimos 5 anos (com menos história, em todos menos um, mín. 3 anos).",
    },
    {
        "id": "dividendos_longos", "numero": 3, "nome": "Dividendos há muitos anos",
        "livro": "Um histórico de dividendos muito longo",
        "regra": "Mais anos seguidos com provento até o ano anterior (Yahoo; empate = maior volume negociado).",
    },
    {
        "id": "empresa_grande", "numero": 4, "nome": "Empresa muito grande",
        "livro": "Uma empresa muito grande, conforme medido pelo número de ações em circulação",
        "regra": "Mais ações em circulação (capital − tesouraria, DFP da CVM), como no livro.",
    },
    {
        "id": "financeira_forte", "numero": 5, "nome": "Posição financeira forte",
        "livro": "Uma posição financeira forte",
        "regra": "Maior liquidez corrente, com patrimônio positivo e dívida de longo prazo ≤ capital de giro (DFP). Bancos e seguradoras ficam de fora.",
    },
    {
        "id": "preco_baixo", "numero": 6, "nome": "Preço baixo por ação",
        "livro": "Um preço baixo em termos de dólares por ação",
        "regra": "Menor preço em R$ na época (sem ajuste por desdobramentos e grupamentos posteriores).",
    },
    {
        "id": "longe_do_maximo", "numero": 7, "nome": "Preço baixo vs. máximo anterior",
        "livro": "Um preço baixo em relação ao preço máximo anterior",
        "regra": "Menor preço ÷ maior fechamento desde 2000 (ajustado por desdobramentos), com 3 anos ou mais de cotação.",
    },
    {
        "id": "qualidade", "numero": 8, "nome": "Alta qualidade",
        "livro": "Uma classificação de qualidade alta por parte da Standard & Poor's",
        "regra": "A nota da S&P mede o crescimento e a estabilidade de lucros e dividendos em 10 anos. Aqui: média dos percentis de % de anos com lucro, crescimento do LPA, % de anos com provento e crescimento dos proventos (mín. 5 anos de DFP).",
    },
]

_status: dict = {
    "running": False, "started_at": None, "finished_at": None, "processed": 0, "total": 0,
    "errors": 0, "etapa": None, "erro_cvm": None,
}
_memo: dict = {"chave": None, "dados": None}
_cache: dict[tuple, dict] = {}


def get_status() -> dict:
    return dict(_status)


# ---------------------------------------------------------------- download e cache


def _mensal(df: pd.DataFrame) -> pd.DataFrame:
    """Diário (Close, Adj Close, Volume, Dividends, Stock Splits) → mensal."""
    df = df.dropna(subset=["Close"])
    df = df[df["Close"] > 0]
    ajust = df["Adj Close"].where(df["Adj Close"] > 0)
    r = ajust.pct_change()
    erro = ((r > RETORNO_DIARIO_MAX) | (r < RETORNO_DIARIO_MIN)).astype(int)
    grupos = df.index.to_period("M")
    return pd.DataFrame({
        "f": df["Close"].groupby(grupos).last(),
        "a": ajust.groupby(grupos).last(),
        "x": df["Close"].groupby(grupos).max(),
        "v": (df["Close"] * df["Volume"].fillna(0)).groupby(grupos).mean(),
        "d": df["Dividends"].fillna(0).groupby(grupos).sum(),
        "s": df["Stock Splits"].fillna(0).replace(0, 1).groupby(grupos).prod(),
        "e": erro.groupby(grupos).max(),
    })


def _baixar(simbolos: list[str]) -> dict[str, pd.DataFrame]:
    dados = yf.download(
        simbolos, period="max", interval="1d", auto_adjust=False, actions=True,
        progress=False, threads=True, group_by="column",
    )
    if dados is None or dados.empty:
        return {}
    if not isinstance(dados.columns, pd.MultiIndex):
        dados.columns = pd.MultiIndex.from_product([dados.columns, simbolos[:1]])
    if dados.index.tz is not None:
        dados.index = dados.index.tz_localize(None)
    resultado = {}
    for s in dados.columns.get_level_values(1).unique():
        df = dados.xs(s, axis=1, level=1)
        for c in ("Dividends", "Stock Splits", "Adj Close", "Volume"):
            if c not in df:
                df[c] = 0 if c != "Adj Close" else df["Close"]
        df = df.dropna(subset=["Close"])
        if len(df) < 20:
            continue
        resultado[str(s)] = _mensal(df)
    return resultado


def _salvar(db: Session, ticker: str, m: pd.DataFrame) -> None:
    registro = db.get(HistoricoMensal, ticker) or HistoricoMensal(ticker=ticker)
    meses = [str(p) for p in m.index]

    def lista(c: str, casas: int) -> list:
        return [None if pd.isna(v) else round(float(v), casas) for v in m[c]]

    registro.dados_json = json.dumps({
        "meses": meses, "f": lista("f", 4), "a": lista("a", 4), "x": lista("x", 4), "v": lista("v", 0),
        "d": lista("d", 6), "s": lista("s", 6), "e": [int(v) for v in m["e"].fillna(0)],
    })
    registro.inicio, registro.fim = meses[0], meses[-1]
    registro.updated_at = datetime.utcnow()
    db.merge(registro)


def universo(db: Session) -> list[str]:
    tickers = {t for (t,) in db.query(ScreenerEntry.ticker).all()}
    return sorted(tickers | set(todos_os_tickers()) | set(IBOVESPA_TICKERS))


async def atualizar(db: Session) -> None:
    global _status
    simbolos = [f"{t}.SA" for t in universo(db)] + [IBOV_YAHOO]
    _status = {
        "running": True, "started_at": datetime.utcnow().isoformat(), "finished_at": None,
        "processed": 0, "total": len(simbolos), "errors": 0, "etapa": "Yahoo: cotações mensais desde 2000",
        "erro_cvm": None,
    }
    loop = asyncio.get_event_loop()
    try:
        for i in range(0, len(simbolos), LOTE_DOWNLOAD):
            lote = simbolos[i : i + LOTE_DOWNLOAD]
            try:
                series = await loop.run_in_executor(None, _baixar, lote)
            except Exception:
                series = {}
            for s in lote:
                if s in series:
                    _salvar(db, IBOV if s == IBOV_YAHOO else s.removesuffix(".SA"), series[s])
                else:
                    _status["errors"] += 1
                _status["processed"] += 1
            db.commit()
        try:
            await loop.run_in_executor(None, cvm.atualizar, db, _status)
        except Exception as e:  # sem a CVM, os critérios de preço e dividendos continuam
            db.rollback()
            _status["erro_cvm"] = f"{type(e).__name__}: {e}"
    finally:
        _memo["chave"] = None
        _cache.clear()
        _status["running"] = False
        _status["etapa"] = None
        _status["finished_at"] = datetime.utcnow().isoformat()


def versao(db: Session) -> tuple:
    h = db.query(func.count(HistoricoMensal.ticker), func.max(HistoricoMensal.updated_at)).one()
    c = db.query(func.count(CvmDemonstrativo.cnpj)).scalar()
    return (*h, c)


# ---------------------------------------------------------------- painel de dados


def carregar(db: Session) -> dict:
    """Matrizes mês × ticker (f, a, x, v, d, s, e), Ibovespa e dados da CVM."""
    chave = versao(db)
    if _memo["chave"] == chave:
        return _memo["dados"]
    colunas: dict[str, dict[str, pd.Series]] = {c: {} for c in "faxvdse"}
    for r in db.query(HistoricoMensal).all():
        d = json.loads(r.dados_json or "{}")
        if not d.get("meses"):
            continue
        indice = pd.PeriodIndex(d["meses"], freq="M")
        for c in "faxvdse":
            colunas[c][r.ticker] = pd.Series(d[c], index=indice, dtype=float)
    mats = {c: pd.DataFrame(v).sort_index() for c, v in colunas.items()}
    ibov = mats["a"].pop(IBOV) if IBOV in mats["a"] else pd.Series(dtype=float)
    for c in "fxvdse":
        mats[c] = mats[c].drop(columns=[IBOV], errors="ignore")
    if not mats["f"].empty:
        meses = pd.period_range(mats["f"].index.min(), mats["f"].index.max(), freq="M")
        mats = {c: m.reindex(meses) for c, m in mats.items()}
        ibov = ibov.reindex(meses)
    codigos, demonstrativos, nomes_cvm = cvm.carregar(db)
    empresas = {
        e.ticker: (e.company_name, e.sector, bool(e.aprovado_graham)) for e in db.query(ScreenerEntry).all()
    }
    dados = {
        **mats, "ibov": ibov, "codigos": codigos, "dfp": demonstrativos, "nomes_cvm": nomes_cvm,
        "empresas": empresas,
    }
    _memo.update(chave=chave, dados=dados)
    return dados


# ---------------------------------------------------------------- seleção num mês


def _acoes_corrigidas(ano: dict, preco: float | None) -> float | None:
    """Ações em circulação na escala certa. Algumas empresas informam a composição do capital
    (ou o lucro por ação) em milhares: entre a quantidade informada, × 1.000 e ÷ 1.000, fica a que
    dá o P/VPA mais perto de 1 com o preço da época (um erro de 1.000 vezes dá P/VPA absurdo)."""
    base = ano.get("acoes") or ano.get("acoes_lpa")
    if not base:
        return None
    patrimonio = ano.get("patrimonio_liquido")
    if not patrimonio or patrimonio <= 0:
        patrimonio = (ano.get("ativo_total") or 0) * 0.3
    if not preco or patrimonio <= 0:
        return base
    opcoes = [base, base * 1000] + ([base / 1000] if base / 1000 >= 1e6 else [])
    return min(opcoes, key=lambda q: abs(math.log(q * preco / patrimonio)))


def _percentil(s: pd.Series) -> pd.Series:
    return s.rank(pct=True) * 100


def candidatos(dados: dict, mes: pd.Period, volume_minimo: float) -> pd.DataFrame:
    """Uma linha por empresa líquida no mês, com todos os indicadores dos 8 critérios."""
    f, a, x, v, d, s = (dados[c] for c in "faxvds")
    if mes not in f.index:
        return pd.DataFrame()
    i = f.index.get_loc(mes)
    preco = f.iloc[i]
    vol = v.iloc[max(0, i - 2) : i + 1].mean()
    ok = preco.notna() & (preco > 0) & a.iloc[i].notna() & (vol >= volume_minimo)
    tickers = [t for t in f.columns if ok.get(t, False)]
    if not tickers:
        return pd.DataFrame()

    # Uma classe por empresa: a mais negociada; para os critérios da CVM, o preço de uma ON/PN
    # (a unit junta várias ações)
    escolhidos: dict[str, str] = {}
    for t in tickers:
        p = t[:4]
        if p not in escolhidos or vol[t] > vol[escolhidos[p]]:
            escolhidos[p] = t
    com_preco = [t for t in f.columns if preco.get(t, 0) and preco.get(t) > 0]

    ano_fiscal = mes.year - 1 if mes.month >= 4 else mes.year - 2
    codigos, dfp = dados["codigos"], dados["dfp"]
    div_anual = d.iloc[: i + 1].groupby(d.index[: i + 1].year).sum()
    primeiro_mes = f.iloc[: i + 1].apply(lambda c: c.first_valid_index())
    splits_depois = s.iloc[i + 1 :].fillna(1).prod() if i + 1 < len(s) else pd.Series(1.0, index=s.columns)
    maximo = x.iloc[:i].max()
    meses_hist = f.iloc[: i + 1].notna().sum()

    linhas = []
    for prefixo, t in escolhidos.items():
        linha = {"ticker": t, "volume": float(vol[t]), "preco": float(preco[t])}
        # 2. DY 12 meses
        div12 = d[t].iloc[max(0, i - 11) : i + 1].sum()
        linha["dy"] = float(div12 / preco[t] * 100) if div12 == div12 else None
        # 3. Anos seguidos com provento até o ano anterior (só anos com cotação)
        inicio = primeiro_mes.get(t)
        seguidos = 0
        if inicio is not None:
            ano = mes.year - 1
            while ano >= inicio.year and ano in div_anual.index and div_anual.at[ano, t] > 0:
                seguidos += 1
                ano -= 1
        linha["anos_dividendos"] = seguidos
        # 2. Só conta o DY de quem paga com recorrência e sem DY absurdo (um provento enorme de
        # uma vez só, tipo 59%, não é "taxa de dividendos alta")
        observados = [a_ for a_ in range(mes.year - ANOS_RECORRENCIA, mes.year) if inicio is not None and a_ >= inicio.year]
        pagos = sum(1 for a_ in observados if a_ in div_anual.index and div_anual.at[a_, t] > 0)
        recorrente = len(observados) >= MIN_ANOS_RECORRENCIA and pagos >= len(observados) - 1
        dy = linha["dy"]
        linha["dy_recorrente"] = dy if dy is not None and 0 < dy <= DY_MAXIMO and recorrente else None
        # 6. Preço em R$ na época
        linha["preco_nominal"] = float(preco[t] * splits_depois.get(t, 1.0))
        # 7. Preço ÷ máximo anterior
        mx = maximo.get(t)
        linha["preco_vs_maximo"] = (
            float(preco[t] / mx * 100) if mx and mx > 0 and meses_hist.get(t, 0) >= MESES_HISTORIA_MAXIMO else None
        )

        # Critérios da CVM
        cnpj = cvm.cnpj_do_ticker(t, codigos)
        anos_cvm = dfp.get(cnpj, {}) if cnpj else {}
        atual = anos_cvm.get(ano_fiscal, {})
        preco_fund = None
        classe = t[4:]
        if classe == "11" or not classe.isdigit():
            irmaos = [c for c in com_preco if c[:4] == prefixo and c[4:] in ("3", "4", "5", "6", "7", "8")]
            if irmaos:
                irmao = max(irmaos, key=lambda c: vol.get(c, 0) or 0)
                preco_fund = float(preco[irmao] * splits_depois.get(irmao, 1.0))
        else:
            preco_fund = linha["preco_nominal"]
        # O número de ações é o da época: o valor de mercado usa o preço da época (sem os
        # desdobramentos posteriores, que o Yahoo aplica para trás)
        acoes = _acoes_corrigidas(atual, preco_fund or linha["preco_nominal"])
        lucro = atual.get("lucro_controladores")
        linha["cnpj"] = cnpj
        linha["acoes"] = acoes
        linha["pl"] = (
            preco_fund * acoes / lucro if preco_fund and acoes and lucro and lucro > 0 else None
        )
        ac, pc = atual.get("ativo_circulante"), atual.get("passivo_circulante")
        pl_contabil, emp = atual.get("patrimonio_liquido"), atual.get("emprestimos_lp")
        forte = (
            ac and pc and pc > 0 and not atual.get("financeira") and (pl_contabil or 0) > 0
            and (emp or 0) <= ac - pc
        )
        linha["liquidez_corrente"] = float(ac / pc) if forte else None

        # 8. Qualidade: lucros (CVM) e proventos (Yahoo) nos últimos 10 anos
        anos_q = [a_ for a_ in range(ano_fiscal - ANOS_QUALIDADE + 1, ano_fiscal + 1) if a_ in anos_cvm]
        lpas = []
        for a_ in anos_q:
            ano_d = anos_cvm[a_]
            n_acoes = _acoes_corrigidas(ano_d, preco_fund or linha["preco_nominal"]) or acoes
            if ano_d.get("lucro_controladores") is not None and n_acoes:
                lpas.append(ano_d["lucro_controladores"] / n_acoes)
        linha["qualidade_base"] = None
        if len(lpas) >= MIN_ANOS_QUALIDADE and inicio is not None:
            k = min(3, len(lpas) // 2)
            ini, fim = np.mean(lpas[:k]), np.mean(lpas[-k:])
            cresc_lucro = (fim - ini) / abs(ini) if ini else (1.0 if fim > 0 else -1.0)
            anos_div = [
                a_ for a_ in range(mes.year - ANOS_QUALIDADE, mes.year) if a_ >= inicio.year and a_ in div_anual.index
            ]
            provs = [float(div_anual.at[a_, t]) for a_ in anos_div]
            if provs:
                k2 = min(3, max(1, len(provs) // 2))
                pi, pf = np.mean(provs[:k2]), np.mean(provs[-k2:])
                cresc_div = (pf - pi) / pi if pi > 0 else (1.0 if pf > 0 else 0.0)
                linha["qualidade_base"] = {
                    "anos_lucro": sum(1 for x_ in lpas if x_ > 0) / len(lpas),
                    "cresc_lucro": max(-10.0, min(10.0, cresc_lucro)),
                    "anos_div": sum(1 for p_ in provs if p_ > 0) / len(provs),
                    "cresc_div": max(-10.0, min(10.0, cresc_div)),
                }
        linhas.append(linha)

    df = pd.DataFrame(linhas).set_index("ticker")
    base = df["qualidade_base"].dropna()
    df["qualidade"] = None
    if len(base):
        q = pd.DataFrame(list(base.values), index=base.index)
        nota = sum(_percentil(q[c]) for c in ("anos_lucro", "cresc_lucro", "anos_div", "cresc_div")) / 4
        df["qualidade"] = nota
    return df.drop(columns=["qualidade_base"])


def tamanho_carteira(n: int, universo: int) -> int | None:
    """n ações (Graham: 30), mas no máximo 1/3 do universo, para a carteira não ser o mercado todo
    nos anos com poucas ações líquidas (começo dos anos 2000). Menos de 5 = ano fora."""
    tamanho = min(n, universo // FRACAO_UNIVERSO)
    return tamanho if tamanho >= MIN_ACOES else None


# (coluna, maior é melhor?)
ORDEM = {
    "pl_baixo": ("pl", False),
    "dy_alto": ("dy_recorrente", True),
    "dividendos_longos": ("anos_dividendos", True),
    "empresa_grande": ("acoes", True),
    "financeira_forte": ("liquidez_corrente", True),
    "preco_baixo": ("preco_nominal", False),
    "longe_do_maximo": ("preco_vs_maximo", False),
    "qualidade": ("qualidade", True),
}


def escolher(df: pd.DataFrame, criterio: str, n: int) -> list[str]:
    coluna, maior = ORDEM[criterio]
    if df.empty or coluna not in df:
        return []
    validos = df[pd.to_numeric(df[coluna], errors="coerce").notna()].copy()
    if criterio in ("dy_alto", "dividendos_longos"):
        validos = validos[validos[coluna] > 0]
    validos[coluna] = validos[coluna].astype(float)
    # Ano sem ações suficientes para o critério fica fora. A posição financeira forte é um filtro
    # (liquidez e dívida): vale com menos ações, se passarem pelo menos MIN_ACOES
    minimo = MIN_ACOES if criterio == "financeira_forte" else n
    if len(validos) < minimo:
        return []
    validos = validos.sort_values([coluna, "volume"], ascending=[not maior, False])
    return list(validos.index[:n])


# ---------------------------------------------------------------- retornos


def retorno(dados: dict, tickers: list[str], mes: pd.Period, meses: int) -> dict[str, float]:
    """Retorno total de cada ação do fim de `mes` até `meses` depois (ou a última cotação)."""
    a, e = dados["a"], dados["e"]
    i = a.index.get_loc(mes)
    j = i + meses
    resultado = {}
    for t in tickers:
        serie = a[t].iloc[i : j + 1]
        if pd.isna(serie.iloc[0]) or (e[t].iloc[i + 1 : j + 1].fillna(0) > 0).any():
            continue
        ultimo = serie.dropna()
        resultado[t] = float(ultimo.iloc[-1] / serie.iloc[0] - 1)
    return resultado


def _media(v: list[float]) -> float | None:
    return float(np.mean(v)) if v else None


def _r(v: float | None, casas: int = 2) -> float | None:
    return None if v is None or not math.isfinite(v) else round(v, casas)


def _cagr(retornos: list[float], anos: float) -> float | None:
    if not retornos or anos <= 0:
        return None
    fator = math.prod(1 + r for r in retornos)
    return (fator ** (1 / anos) - 1) * 100 if fator > 0 else -100.0


def _ipca_periodo(ipca: dict[str, float], mes: pd.Period, meses: int) -> float | None:
    chaves = [str(mes + k) for k in range(1, meses + 1)]
    if not all(c in ipca for c in chaves):
        return None
    return math.prod(1 + ipca[c] / 100 for c in chaves) - 1


def analisar(
    db: Session,
    ipca_mensal: dict[str, float],
    n: int = 30,
    prazo: int = 3,
    volume_minimo: float = 1_000_000,
    semente: int = 0,
) -> dict:
    chave = (versao(db), n, prazo, volume_minimo, semente, len(ipca_mensal))
    if chave in _cache:
        return _cache[chave]
    dados = carregar(db)
    f = dados["f"]
    if f.empty:
        return {"criterios": [], "anos": [], "ultimo_mes": None}
    ultimo = f.index.max()
    # Último mês com cotação de verdade (o mês corrente pode estar no começo)
    formacoes = [p for p in f.index if p.month == MES_FORMACAO and p + 12 <= ultimo]
    rng = np.random.default_rng(semente)

    anos: list[dict] = []
    por_criterio: dict[str, list[dict]] = {c["id"]: [] for c in CRITERIOS}
    for mes in formacoes:
        cand = candidatos(dados, mes, volume_minimo)
        if cand.empty:
            continue
        r1 = retorno(dados, list(cand.index), mes, 12)
        tem_prazo = mes + 12 * prazo <= ultimo
        rp = retorno(dados, list(cand.index), mes, 12 * prazo) if tem_prazo else {}
        uni = list(r1.values())
        n_ano = tamanho_carteira(n, len(uni))
        if n_ano is None:
            continue
        ib = dados["ibov"]
        ibov1 = float(ib[mes + 12] / ib[mes] - 1) if pd.notna(ib.get(mes)) and pd.notna(ib.get(mes + 12)) else None
        ibovp = (
            float(ib[mes + 12 * prazo] / ib[mes] - 1)
            if tem_prazo and pd.notna(ib.get(mes)) and pd.notna(ib.get(mes + 12 * prazo)) else None
        )
        # Carteiras sorteadas: retorno em 1 ano de SORTEIOS carteiras de n ações ao acaso
        arr = np.array(uni)
        sorteio = None
        if len(arr) >= n_ano:
            idx = np.argsort(rng.random((SORTEIOS, len(arr))), axis=1)[:, :n_ano]
            sorteio = arr[idx].mean(axis=1)
        anos.append({
            "ano": mes.year, "mes": str(mes), "n_universo": len(uni), "n_carteira": n_ano,
            "universo": _media(uni), "universo_prazo": _media(list(rp.values())) if tem_prazo else None,
            "ibov": ibov1, "ibov_prazo": ibovp,
            "ipca": _ipca_periodo(ipca_mensal, mes, 12),
            "ipca_prazo": _ipca_periodo(ipca_mensal, mes, 12 * prazo) if tem_prazo else None,
            "_sorteio": sorteio,
        })
        for c in CRITERIOS:
            escolha = escolher(cand, c["id"], n_ano)
            if not escolha:
                continue
            ret1 = [r1[t] for t in escolha if t in r1]
            retp = [rp[t] for t in escolha if t in rp]
            if not ret1:
                continue
            valor = _media(ret1)
            por_criterio[c["id"]].append({
                "ano": mes.year,
                "n": len(escolha),
                "retorno": valor,
                "retorno_prazo": _media(retp) if tem_prazo and retp else None,
                "percentil_sorteio": float((sorteio < valor).mean() * 100) if sorteio is not None else None,
                "acoes": escolha,
            })

    info_anos = {a_["ano"]: a_ for a_ in anos}
    primeiros = [v[0]["ano"] for v in por_criterio.values() if v]
    comum_inicio = max(primeiros) if len(primeiros) == len(CRITERIOS) else None

    criterios = []
    for c in CRITERIOS:
        lista = por_criterio[c["id"]]
        criterios.append({
            **c,
            "anos": [
                {
                    **{k: v for k, v in item.items() if k not in ("retorno", "retorno_prazo")},
                    "retorno": _r(item["retorno"] * 100),
                    "retorno_prazo": _r(item["retorno_prazo"] * 100) if item["retorno_prazo"] is not None else None,
                    "percentil_sorteio": _r(item["percentil_sorteio"], 1),
                }
                for item in lista
            ],
            "resumo": resumo(lista, info_anos, prazo, rng, n),
            "resumo_comum": resumo([i for i in lista if comum_inicio and i["ano"] >= comum_inicio], info_anos, prazo, rng, n),
        })

    # Seleção de hoje: cada critério no último mês completo
    hoje = ultimo - 1 if ultimo.month == datetime.now().month and ultimo.year == datetime.now().year else ultimo
    atual = candidatos(dados, hoje, volume_minimo)
    for crit in criterios:
        crit["selecao_atual"] = _selecao_atual(atual, crit["id"], tamanho_carteira(n, len(atual)) or n, dados)

    resultado = {
        "n": n, "prazo": prazo, "volume_minimo": volume_minimo, "semente": semente,
        "ultimo_mes": str(ultimo), "mes_selecao_atual": str(hoje),
        "ano_inicio_comum": comum_inicio,
        "anos_com_cvm": sorted({a_ for d_ in dados["dfp"].values() for a_ in d_}),
        "acoes_com_historico": int(f.shape[1]),
        "anos": [
            {
                **{k: v for k, v in a_.items() if not k.startswith("_") and k not in ("universo", "universo_prazo", "ibov", "ibov_prazo", "ipca", "ipca_prazo")},
                **{k: _r(a_[k] * 100) if a_[k] is not None else None for k in ("universo", "universo_prazo", "ibov", "ibov_prazo", "ipca", "ipca_prazo")},
            }
            for a_ in anos
        ],
        "criterios": criterios,
    }
    _cache[chave] = resultado
    return resultado


def resumo(lista: list[dict], info: dict[int, dict], prazo: int, rng: np.random.Generator, n: int) -> dict | None:
    """Estratégia remontada todo junho (1 ano por vez) e experiências de `prazo` anos, no período do critério."""
    if not lista:
        return None
    anos = [i["ano"] for i in lista]
    ret = [i["retorno"] for i in lista]
    uni = [info[a]["universo"] for a in anos]
    ibov = [info[a]["ibov"] for a in anos]
    ipca = [info[a]["ipca"] for a in anos]
    k = len(anos)
    cagr = _cagr(ret, k)
    cagr_uni = _cagr(uni, k)
    cagr_ibov = _cagr(ibov, k) if all(v is not None for v in ibov) else None
    cagr_ipca = _cagr(ipca, k) if all(v is not None for v in ipca) else None
    real = ((1 + cagr / 100) / (1 + cagr_ipca / 100) - 1) * 100 if cagr is not None and cagr_ipca is not None else None

    # Percentil contra estratégias sorteadas (n ações ao acaso todo ano, nos mesmos anos)
    sorteios = [info[a]["_sorteio"] for a in anos]
    percentil = None
    if all(s is not None for s in sorteios):
        fator = np.prod(np.vstack(sorteios) + 1, axis=0)
        cagr_s = (np.maximum(fator, 1e-12) ** (1 / k) - 1) * 100
        percentil = float((cagr_s < cagr).mean() * 100)

    # Experiências de `prazo` anos (como a de Graham, 1968–1971)
    exp = [(i["ano"], i["retorno_prazo"]) for i in lista if i["retorno_prazo"] is not None]
    exp_uni = [info[a]["universo_prazo"] for a, _ in exp]
    exp_ibov = [info[a]["ibov_prazo"] for a, _ in exp]

    def anual(v: float) -> float:
        return ((1 + v) ** (1 / prazo) - 1) * 100 if v > -1 else -100.0

    return {
        "ano_inicio": anos[0],
        "ano_fim": anos[-1] + 1,
        "anos": k,
        "acoes_media": _r(float(np.mean([i["n"] for i in lista])), 1),
        "cagr": _r(cagr),
        "cagr_universo": _r(cagr_uni),
        "cagr_ibov": _r(cagr_ibov),
        "cagr_ipca": _r(cagr_ipca),
        "cagr_real": _r(real),
        "excesso_universo": _r(cagr - cagr_uni) if cagr is not None and cagr_uni is not None else None,
        "pct_anos_bate_universo": _r(100 * sum(r > u for r, u in zip(ret, uni)) / k, 1),
        "pct_anos_bate_ibov": _r(100 * sum(r > b for r, b in zip(ret, ibov) if b is not None) / max(1, sum(b is not None for b in ibov)), 1),
        "pior_ano": _r(min(ret) * 100),
        "melhor_ano": _r(max(ret) * 100),
        "percentil_sorteio": _r(percentil, 1),
        "experiencias": len(exp),
        "experiencia_media_anual": _r(float(np.mean([anual(v) for _, v in exp]))) if exp else None,
        "experiencia_universo_anual": _r(float(np.mean([anual(v) for v in exp_uni]))) if exp else None,
        "experiencia_ibov_anual": _r(float(np.mean([anual(v) for v in exp_ibov if v is not None]))) if exp and any(v is not None for v in exp_ibov) else None,
        "pct_experiencias_bate_universo": _r(100 * sum(v > u for (_, v), u in zip(exp, exp_uni)) / len(exp), 1) if exp else None,
    }


def _selecao_atual(df: pd.DataFrame, criterio: str, n: int, dados: dict) -> list[dict]:
    coluna, _ = ORDEM[criterio]
    escolha = escolher(df, criterio, n)
    itens = []
    for t in escolha:
        nome, setor, graham = dados["empresas"].get(t, (None, None, False))
        cnpj = df.at[t, "cnpj"] if "cnpj" in df else None
        valor = df.at[t, coluna]
        itens.append({
            "ticker": t,
            "empresa": nome or (dados["nomes_cvm"].get(cnpj) if cnpj else None),
            "setor": setor,
            "aprovado_graham": graham,
            "valor": _r(float(valor), 2) if valor is not None and pd.notna(valor) else None,
            "preco": _r(float(df.at[t, "preco"])),
            "dy": _r(float(df.at[t, "dy"])) if pd.notna(df.at[t, "dy"]) else None,
            "pl": _r(float(df.at[t, "pl"])) if pd.notna(df.at[t, "pl"]) else None,
        })
    return itens
