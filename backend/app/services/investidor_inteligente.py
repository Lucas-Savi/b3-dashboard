"""
Seleção de ações pelos critérios de "O Investidor Inteligente" (Benjamin Graham, ed. revisada de 1973).

Três seleções:
- Defensivo (cap. 14): sete critérios para quem quer pouco trabalho e segurança.
- Empreendedor (cap. 15): critérios mais frouxos, para quem garimpa barganhas.
- Net-nets (cap. 15, "barganhas"): preço abaixo de 2/3 do capital de giro líquido
  depois de descontar todas as dívidas (NCAV).

Adaptações ao Brasil e aos dados abertos (Yahoo Finance):
- Tamanho: Graham pedia vendas ≥ US$ 100 mi (1971). Corrigido pela inflação americana,
  isso dá uns US$ 750 mi, ~R$ 4 bi. O mínimo é ajustável na tela.
- O Yahoo só entrega 4 ou 5 anos de demonstrativos. Graham pedia 10 anos de lucro
  positivo e 10 anos de crescimento: aqui vale o que houver, e a tela mostra quantos anos
  foram analisados. O crescimento mínimo de +33% em 10 anos vira a taxa anual
  equivalente (2,92% a.a.) aplicada ao período disponível.
- Dividendos: o histórico de proventos do Yahoo é longo, então os 20 anos seguidos valem.
"""
import json
import math
from dataclasses import dataclass, field

import pandas as pd

from app.models.stock import ScreenerEntry

# Graham: vendas ≥ US$ 100 mi em 1971 ≈ R$ 4 bi hoje. Ativos de utilities: metade disso
RECEITA_MIN_PADRAO = 4_000_000_000.0
# +1/3 de lucro em 10 anos = 2,92% ao ano
CRESCIMENTO_ANUAL_DEFENSIVO = ((4 / 3) ** (1 / 10) - 1) * 100

SETOR_UTILITIES = "Utilities"
SETOR_FINANCEIRO = "Financial Services"

OK, FALHA, SEM_DADO, NA = "ok", "falha", "sem_dado", "na"


# ---------------------------------------------------------------------------
# Extração dos demonstrativos (DataFrames do yfinance: linhas = contas, colunas = datas)
# ---------------------------------------------------------------------------

def _valor(df: pd.DataFrame, nomes: list[str], coluna) -> float | None:
    for nome in nomes:
        if nome in df.index:
            v = df.at[nome, coluna]
            if v is not None and not pd.isna(v):
                return float(v)
    return None


def _colunas_por_data(df: pd.DataFrame | None) -> list:
    """Colunas do mais recente para o mais antigo, sem as colunas totalmente vazias."""
    if df is None or df.empty:
        return []
    cols = [c for c in df.columns if not df[c].isna().all()]
    return sorted(cols, reverse=True)


def extrair_demonstrativos(
    dre: pd.DataFrame | None,
    balanco: pd.DataFrame | None,
    vpa: float | None = None,
    cambio: float = 1.0,
) -> dict:
    """
    dre: demonstração de resultado anual; balanco: balanço patrimonial anual.
    vpa: valor patrimonial por ação em R$ (usado para estimar o número de ações).
    cambio: multiplica valores em moeda estrangeira para chegar a R$.
    """
    out: dict = {
        "receita": None, "ativo_total": None, "ativo_circulante": None,
        "passivo_circulante": None, "passivo_total": None, "divida_longo_prazo": None,
        "patrimonio_liquido": None, "patrimonio_tangivel": None, "acoes": None,
        "lucros_json": None,
    }

    def conv(v: float | None) -> float | None:
        return None if v is None else v * cambio

    cols_bp = _colunas_por_data(balanco)
    if cols_bp:
        c = cols_bp[0]
        out["ativo_total"] = conv(_valor(balanco, ["Total Assets"], c))
        out["ativo_circulante"] = conv(_valor(balanco, ["Current Assets"], c))
        out["passivo_circulante"] = conv(_valor(balanco, ["Current Liabilities"], c))
        out["passivo_total"] = conv(_valor(balanco, ["Total Liabilities Net Minority Interest"], c))
        out["divida_longo_prazo"] = conv(_valor(
            balanco, ["Long Term Debt", "Long Term Debt And Capital Lease Obligation"], c))
        out["patrimonio_liquido"] = conv(_valor(balanco, ["Stockholders Equity", "Common Stock Equity"], c))
        out["patrimonio_tangivel"] = conv(_valor(balanco, ["Tangible Book Value"], c))
        if out["divida_longo_prazo"] is None and out["passivo_total"] is not None:
            # Sem a linha de dívida de longo prazo no balanço, a empresa não tem esse tipo de dívida
            out["divida_longo_prazo"] = 0.0
        # Número de ações coerente com o P/VPA mostrado: PL / VPA
        if out["patrimonio_liquido"] and vpa and vpa > 0:
            out["acoes"] = out["patrimonio_liquido"] / vpa
        else:
            out["acoes"] = _valor(balanco, ["Ordinary Shares Number", "Share Issued"], c)

    cols_dre = _colunas_por_data(dre)
    if cols_dre:
        out["receita"] = conv(_valor(dre, ["Total Revenue", "Operating Revenue"], cols_dre[0]))
        lucros = []
        for c in cols_dre:
            lucro = conv(_valor(dre, ["Net Income Common Stockholders", "Net Income"], c))
            lpa = conv(_valor(dre, ["Diluted EPS", "Basic EPS"], c))
            if lpa is None and lucro is not None and out["acoes"]:
                lpa = lucro / out["acoes"]
            if lucro is None and lpa is None:
                continue
            lucros.append({
                "ano": int(pd.Timestamp(c).year),
                "lucro": round(lucro, 2) if lucro is not None else None,
                "lpa": round(lpa, 4) if lpa is not None else None,
            })
        lucros.sort(key=lambda x: x["ano"])
        out["lucros_json"] = json.dumps(lucros) if lucros else None

    return out


# ---------------------------------------------------------------------------
# Indicadores derivados
# ---------------------------------------------------------------------------

@dataclass
class Indicadores:
    lucros: list[dict] = field(default_factory=list)  # do mais antigo para o mais recente
    lpa_medio_3a: float | None = None
    pl_medio_3a: float | None = None
    liquidez: float | None = None
    capital_giro: float | None = None
    vpa_tangivel: float | None = None
    ncav_acao: float | None = None
    crescimento_lpa_anual: float | None = None
    anos_crescimento: int | None = None


def _lpas(lucros: list[dict]) -> list[float | None]:
    return [l.get("lpa") if l.get("lpa") is not None else l.get("lucro") for l in lucros]


def crescimento_suavizado(valores: list[float]) -> tuple[float | None, int | None]:
    """
    Como Graham: compara a média dos primeiros anos com a dos últimos (3 anos com 8+ de
    histórico, 2 com 4+, 1 abaixo disso). Devolve a taxa anual composta (%) e o período em anos.
    """
    n = len(valores)
    if n < 2:
        return None, None
    k = 3 if n >= 8 else 2 if n >= 4 else 1
    inicio = sum(valores[:k]) / k
    fim = sum(valores[-k:]) / k
    anos = n - k
    if inicio <= 0:
        return None, anos
    if fim <= 0:
        return -100.0, anos
    return round(((fim / inicio) ** (1 / anos) - 1) * 100, 2), anos


def calcular_indicadores(e: ScreenerEntry) -> Indicadores:
    ind = Indicadores()
    if e.lucros_json:
        try:
            ind.lucros = json.loads(e.lucros_json)
        except (TypeError, ValueError):
            ind.lucros = []

    lpas = _lpas(ind.lucros)
    ultimos3 = [v for v in lpas[-3:] if v is not None]
    if len(ultimos3) == 3 and all(l.get("lpa") is not None for l in ind.lucros[-3:]):
        ind.lpa_medio_3a = round(sum(ultimos3) / 3, 4)
        if e.price and ind.lpa_medio_3a > 0:
            ind.pl_medio_3a = round(e.price / ind.lpa_medio_3a, 2)

    so_lpa = [l["lpa"] for l in ind.lucros if l.get("lpa") is not None]
    serie = so_lpa if len(so_lpa) == len(ind.lucros) else [v for v in lpas if v is not None]
    ind.crescimento_lpa_anual, ind.anos_crescimento = crescimento_suavizado(serie)

    if e.ativo_circulante is not None and e.passivo_circulante:
        ind.liquidez = round(e.ativo_circulante / e.passivo_circulante, 2)
        ind.capital_giro = e.ativo_circulante - e.passivo_circulante
    elif e.liquidez_corrente is not None:
        ind.liquidez = e.liquidez_corrente

    if e.acoes and e.acoes > 0:
        if e.patrimonio_tangivel is not None:
            ind.vpa_tangivel = round(e.patrimonio_tangivel / e.acoes, 2)
        if e.ativo_circulante is not None and e.passivo_total is not None:
            ind.ncav_acao = round((e.ativo_circulante - e.passivo_total) / e.acoes, 2)
    return ind


# ---------------------------------------------------------------------------
# Critérios
# ---------------------------------------------------------------------------

def _crit(id_: str, nome: str, regra: str, status: str, detalhe: str) -> dict:
    return {"id": id_, "nome": nome, "regra": regra, "status": status, "detalhe": detalhe}


def _bi(v: float) -> str:
    return f"R$ {v / 1e9:.2f} bi".replace(".", ",")


def _n(v: float, casas: int = 2) -> str:
    return f"{v:.{casas}f}".replace(".", ",")


def _lucros_positivos(ind: Indicadores, anos: int | None, id_: str, nome: str, regra: str) -> dict:
    serie = ind.lucros[-anos:] if anos else ind.lucros
    valores = [l.get("lucro") if l.get("lucro") is not None else l.get("lpa") for l in serie]
    valores = [v for v in valores if v is not None]
    if len(valores) < 3:
        return _crit(id_, nome, regra, SEM_DADO, "Menos de 3 anos de demonstrativos")
    positivos = sum(1 for v in valores if v > 0)
    status = OK if positivos == len(valores) else FALHA
    return _crit(id_, nome, regra, status, f"Lucro em {positivos} de {len(valores)} anos disponíveis")


def _situacao_financeira(e: ScreenerEntry, ind: Indicadores, liq_min: float, divida_x_giro: float,
                         id_: str, regra: str) -> dict:
    nome = "Situação financeira"
    if e.sector == SETOR_FINANCEIRO:
        return _crit(id_, nome, regra, NA, "Bancos e seguradoras não têm ativo/passivo circulante")
    if e.sector == SETOR_UTILITIES:
        regra_u = "Utilities: dívida de longo prazo ≤ 2× o patrimônio líquido"
        if e.divida_longo_prazo is None or not e.patrimonio_liquido:
            return _crit(id_, nome, regra_u, SEM_DADO, "Sem balanço")
        razao = e.divida_longo_prazo / e.patrimonio_liquido
        return _crit(id_, nome, regra_u, OK if razao <= 2 else FALHA,
                     f"Dívida LP = {_n(razao)}× o patrimônio")
    if ind.liquidez is None or ind.capital_giro is None or e.divida_longo_prazo is None:
        return _crit(id_, nome, regra, SEM_DADO, "Sem balanço")
    liq_ok = ind.liquidez >= liq_min
    div_ok = ind.capital_giro > 0 and e.divida_longo_prazo <= divida_x_giro * ind.capital_giro
    giro = f"dívida LP {_bi(e.divida_longo_prazo)} × capital de giro {_bi(ind.capital_giro)}"
    return _crit(id_, nome, regra, OK if liq_ok and div_ok else FALHA,
                 f"Liquidez {_n(ind.liquidez)}; {giro}")


def criterios_defensivo(e: ScreenerEntry, ind: Indicadores, receita_min: float) -> list[dict]:
    c = []

    # 1. Tamanho adequado
    regra = f"Receita anual ≥ {_bi(receita_min)} (utilities: ativos ≥ {_bi(receita_min / 2)})"
    if e.sector == SETOR_UTILITIES:
        v, minimo, rotulo = e.ativo_total, receita_min / 2, "Ativos"
    else:
        v, minimo, rotulo = e.receita, receita_min, "Receita"
    if v is None:
        c.append(_crit("tamanho", "Tamanho adequado", regra, SEM_DADO, "Sem demonstrativo"))
    else:
        c.append(_crit("tamanho", "Tamanho adequado", regra, OK if v >= minimo else FALHA, f"{rotulo} {_bi(v)}"))

    # 2. Situação financeira forte
    c.append(_situacao_financeira(
        e, ind, 2.0, 1.0, "situacao",
        "Liquidez corrente ≥ 2 e dívida de longo prazo ≤ capital de giro líquido"))

    # 3. Estabilidade de lucros
    c.append(_lucros_positivos(ind, None, "estabilidade", "Estabilidade de lucros",
                               "Lucro positivo em todos os anos (Graham: 10 anos; Yahoo dá 4 a 5)"))

    # 4. Histórico de dividendos
    regra = "Dividendos pagos sem interrupção há pelo menos 20 anos"
    if e.anos_dividendos_seguidos is None:
        c.append(_crit("dividendos", "Histórico de dividendos", regra, SEM_DADO, "Sem histórico de proventos"))
    else:
        anos = e.anos_dividendos_seguidos
        c.append(_crit("dividendos", "Histórico de dividendos", regra, OK if anos >= 20 else FALHA,
                       f"{anos} {'ano seguido' if anos == 1 else 'anos seguidos'}"))

    # 5. Crescimento dos lucros
    regra = f"LPA +1/3 em 10 anos (≥ {_n(CRESCIMENTO_ANUAL_DEFENSIVO)}% a.a.), médias no início e no fim"
    if ind.anos_crescimento is None or ind.anos_crescimento < 2:
        c.append(_crit("crescimento", "Crescimento dos lucros", regra, SEM_DADO, "Menos de 3 anos de LPA"))
    elif ind.crescimento_lpa_anual is None:
        c.append(_crit("crescimento", "Crescimento dos lucros", regra, FALHA, "Prejuízo no início do período"))
    else:
        g = ind.crescimento_lpa_anual
        c.append(_crit("crescimento", "Crescimento dos lucros", regra,
                       OK if g >= CRESCIMENTO_ANUAL_DEFENSIVO else FALHA,
                       f"{_n(g)}% a.a. em {ind.anos_crescimento} anos"))

    # 6. P/L moderado sobre o lucro médio de 3 anos
    regra = "Preço ≤ 15× o LPA médio dos últimos 3 anos"
    if ind.pl_medio_3a is not None:
        c.append(_crit("pl", "P/L moderado", regra, OK if ind.pl_medio_3a <= 15 else FALHA,
                       f"P/L médio 3 anos = {_n(ind.pl_medio_3a)}"))
    elif ind.lpa_medio_3a is not None and ind.lpa_medio_3a <= 0:
        c.append(_crit("pl", "P/L moderado", regra, FALHA, "LPA médio de 3 anos negativo"))
    else:
        c.append(_crit("pl", "P/L moderado", regra, SEM_DADO, "Menos de 3 anos de LPA"))

    # 7. Preço moderado em relação aos ativos
    regra = "P/VPA ≤ 1,5, ou P/L (3 anos) × P/VPA ≤ 22,5"
    pl = ind.pl_medio_3a if ind.pl_medio_3a is not None else (e.pl if e.pl and e.pl > 0 else None)
    if e.pvpa is None:
        c.append(_crit("pvpa", "Preço sobre ativos", regra, SEM_DADO, "Sem P/VPA"))
    elif e.pvpa <= 1.5:
        c.append(_crit("pvpa", "Preço sobre ativos", regra, OK, f"P/VPA = {_n(e.pvpa)}"))
    elif pl is not None:
        produto = pl * e.pvpa
        c.append(_crit("pvpa", "Preço sobre ativos", regra, OK if produto <= 22.5 else FALHA,
                       f"P/VPA = {_n(e.pvpa)}; P/L × P/VPA = {_n(produto)}"))
    else:
        c.append(_crit("pvpa", "Preço sobre ativos", regra, FALHA, f"P/VPA = {_n(e.pvpa)}, sem lucro"))
    return c


def criterios_empreendedor(e: ScreenerEntry, ind: Indicadores) -> list[dict]:
    c = [_situacao_financeira(
        e, ind, 1.5, 1.1, "situacao",
        "Liquidez corrente ≥ 1,5 e dívida de longo prazo ≤ 110% do capital de giro líquido")]

    c.append(_lucros_positivos(ind, 5, "estabilidade", "Estabilidade de lucros",
                               "Nenhum prejuízo nos últimos 5 anos"))

    regra = "Paga algum dividendo atualmente"
    if e.dy_12m is None:
        c.append(_crit("dividendos", "Dividendos", regra, SEM_DADO, "Sem histórico de proventos"))
    else:
        c.append(_crit("dividendos", "Dividendos", regra, OK if e.dy_12m > 0 else FALHA,
                       f"DY 12M = {_n(e.dy_12m)}%"))

    regra = "Lucro do último ano maior que o do início do período (Graham: ~5 anos antes)"
    lpas = [v for v in _lpas(ind.lucros) if v is not None]
    if len(lpas) < 3:
        c.append(_crit("crescimento", "Crescimento dos lucros", regra, SEM_DADO, "Menos de 3 anos de LPA"))
    else:
        primeiro, ultimo = ind.lucros[0]["ano"], ind.lucros[-1]["ano"]
        c.append(_crit("crescimento", "Crescimento dos lucros", regra, OK if lpas[-1] > lpas[0] else FALHA,
                       f"LPA {ultimo}: {_n(lpas[-1])} × {primeiro}: {_n(lpas[0])}"))

    regra = "Preço < 120% do valor patrimonial tangível por ação"
    if e.price is None or ind.vpa_tangivel is None:
        c.append(_crit("preco", "Preço", regra, SEM_DADO, "Sem patrimônio tangível"))
    elif ind.vpa_tangivel <= 0:
        c.append(_crit("preco", "Preço", regra, FALHA, "Patrimônio tangível negativo"))
    else:
        razao = e.price / ind.vpa_tangivel
        c.append(_crit("preco", "Preço", regra, OK if razao < 1.2 else FALHA,
                       f"Preço = {_n(razao * 100, 0)}% do VPA tangível (R$ {_n(ind.vpa_tangivel)})"))
    return c


def criterios_netnet(e: ScreenerEntry, ind: Indicadores) -> list[dict]:
    regra_ncav = "Ativo circulante maior que todas as dívidas (passivo total)"
    regra_preco = "Preço ≤ 2/3 do NCAV por ação"
    if e.sector == SETOR_FINANCEIRO:
        return [
            _crit("ncav", "Capital de giro líquido (NCAV)", regra_ncav, NA, "Não se aplica a bancos e seguradoras"),
            _crit("preco", "Preço de barganha", regra_preco, NA, "Não se aplica a bancos e seguradoras"),
        ]
    if ind.ncav_acao is None or e.price is None:
        return [
            _crit("ncav", "Capital de giro líquido (NCAV)", regra_ncav, SEM_DADO, "Sem balanço"),
            _crit("preco", "Preço de barganha", regra_preco, SEM_DADO, "Sem balanço"),
        ]
    ncav_ok = ind.ncav_acao > 0
    c = [_crit("ncav", "Capital de giro líquido (NCAV)", regra_ncav, OK if ncav_ok else FALHA,
               f"NCAV = R$ {_n(ind.ncav_acao)} por ação")]
    if ncav_ok:
        razao = e.price / ind.ncav_acao
        c.append(_crit("preco", "Preço de barganha", regra_preco, OK if razao <= 2 / 3 else FALHA,
                       f"Preço = {_n(razao * 100, 0)}% do NCAV"))
    else:
        c.append(_crit("preco", "Preço de barganha", regra_preco, FALHA, "NCAV negativo"))
    return c


# ---------------------------------------------------------------------------
# Seleção
# ---------------------------------------------------------------------------

PERFIS = ("defensivo", "empreendedor", "netnet")


def _chave_desempate(perfil: str, e: ScreenerEntry, ind: Indicadores) -> float:
    """Menor é melhor; sem dado vai para o fim."""
    if perfil == "defensivo":
        pl = ind.pl_medio_3a if ind.pl_medio_3a is not None else e.pl
        if pl is None or pl <= 0 or e.pvpa is None:
            return math.inf
        return pl * e.pvpa
    if perfil == "empreendedor":
        if e.price is None or not ind.vpa_tangivel or ind.vpa_tangivel <= 0:
            return math.inf
        return e.price / ind.vpa_tangivel
    if e.price is None or not ind.ncav_acao or ind.ncav_acao <= 0:
        return math.inf
    return e.price / ind.ncav_acao


def selecionar(
    db_rows: list[ScreenerEntry],
    perfil: str = "defensivo",
    receita_min: float = RECEITA_MIN_PADRAO,
    minimo_criterios: int | None = None,
) -> list[dict]:
    """
    Avalia cada ação e ordena: aprovadas em tudo primeiro, depois por % de critérios atendidos
    e, no empate, pelo indicador de preço do perfil (P/L × P/VPA, preço/VPA tangível ou preço/NCAV).
    Critério "não se aplica" fica fora da conta; "sem dado" conta como não atendido.
    """
    itens = []
    for e in db_rows:
        ind = calcular_indicadores(e)
        if perfil == "empreendedor":
            crits = criterios_empreendedor(e, ind)
        elif perfil == "netnet":
            crits = criterios_netnet(e, ind)
        else:
            crits = criterios_defensivo(e, ind, receita_min)
        aplicaveis = [c for c in crits if c["status"] != NA]
        if not aplicaveis:
            continue
        atendidos = sum(1 for c in aplicaveis if c["status"] == OK)
        if minimo_criterios is not None and atendidos < minimo_criterios:
            continue
        itens.append({
            "entry": e,
            "ind": ind,
            "criterios": crits,
            "atendidos": atendidos,
            "aplicaveis": len(aplicaveis),
            "aprovado": atendidos == len(aplicaveis),
            "desempate": _chave_desempate(perfil, e, ind),
        })

    itens.sort(key=lambda i: (not i["aprovado"], -i["atendidos"] / i["aplicaveis"], i["desempate"]))
    for pos, item in enumerate(itens, start=1):
        item["posicao"] = pos
    return itens
