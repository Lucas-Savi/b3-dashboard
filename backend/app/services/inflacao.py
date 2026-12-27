"""
Inflação anual oficial (IPCA, IBGE) por ano-calendário.

Fonte: série 433 do SGS do Banco Central (IPCA mensal, % ao mês), aberta e sem login:
https://api.bcb.gov.br/dados/serie/bcdata.sgs.433/dados?formato=json
O IPCA do ano é o acumulado dos 12 meses: (Π (1 + mês/100) − 1) × 100.
Só entram anos com os 12 meses divulgados. O resultado fica no SQLite por 24 h.

Se o Banco Central não responder, usa a tabela IPCA_ANUAL abaixo (valores do IBGE).
"""

import json
from datetime import datetime, timedelta

import httpx
from sqlalchemy.orm import Session

from app.models.stock import InflacaoCache

URL_SGS_IPCA = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.433/dados"
VALIDADE = timedelta(hours=24)

# IPCA acumulado no ano (%), divulgado pelo IBGE. Usado se a API do Banco Central falhar.
IPCA_ANUAL: dict[int, float] = {
    1999: 8.94, 2000: 5.97, 2001: 7.67, 2002: 12.53, 2003: 9.30, 2004: 7.60,
    2005: 5.69, 2006: 3.14, 2007: 4.46, 2008: 5.90, 2009: 4.31,
    2010: 5.91, 2011: 6.50, 2012: 5.84, 2013: 5.91, 2014: 6.41,
    2015: 10.67, 2016: 6.29, 2017: 2.95, 2018: 3.75, 2019: 4.31,
    2020: 4.52, 2021: 10.06, 2022: 5.79, 2023: 4.62, 2024: 4.83,
    2025: 4.26,
}


def acumular_por_ano(mensais: list[dict]) -> dict[int, float]:
    """mensais: [{"data": "dd/mm/aaaa", "valor": "0.33"}] como devolve o SGS."""
    por_ano: dict[int, dict[int, float]] = {}
    for item in mensais:
        try:
            _, mes, ano = (int(p) for p in item["data"].split("/"))
            valor = float(str(item["valor"]).replace(",", "."))
        except (KeyError, ValueError):
            continue
        por_ano.setdefault(ano, {})[mes] = valor

    anuais: dict[int, float] = {}
    for ano, meses in por_ano.items():
        if len(meses) < 12:
            continue
        fator = 1.0
        for v in meses.values():
            fator *= 1 + v / 100
        anuais[ano] = round((fator - 1) * 100, 2)
    return anuais


def _baixar_sgs() -> list[dict]:
    resposta = httpx.get(
        URL_SGS_IPCA,
        params={"formato": "json", "dataInicial": "01/01/1995"},
        timeout=20,
    )
    resposta.raise_for_status()
    return resposta.json()


def _baixar_bcb() -> dict[int, float]:
    return acumular_por_ano(_baixar_sgs())


def mensais_por_chave(mensais: list[dict]) -> dict[str, float]:
    """SGS → {"AAAA-MM": IPCA do mês em %}."""
    resultado: dict[str, float] = {}
    for item in mensais:
        try:
            _, mes, ano = (int(p) for p in item["data"].split("/"))
            resultado[f"{ano:04d}-{mes:02d}"] = float(str(item["valor"]).replace(",", "."))
        except (KeyError, ValueError):
            continue
    return resultado


def mensais_da_tabela(ate: str) -> dict[str, float]:
    """Sem o Banco Central: reparte o IPCA de cada ano da tabela por igual nos 12 meses
    (juros compostos). Meses depois do último ano da tabela usam o último ano (estimativa)."""
    ultimo = max(IPCA_ANUAL)
    ano_fim = int(ate[:4])
    resultado: dict[str, float] = {}
    for ano in range(min(IPCA_ANUAL), ano_fim + 1):
        taxa = IPCA_ANUAL.get(ano, IPCA_ANUAL[ultimo])
        mensal = ((1 + taxa / 100) ** (1 / 12) - 1) * 100
        for mes in range(1, 13):
            chave = f"{ano:04d}-{mes:02d}"
            if chave <= ate:
                resultado[chave] = round(mensal, 4)
    return resultado


def ipca_mensal(db: Session, ate: str | None = None) -> tuple[dict[str, float], str]:
    """Devolve ({"AAAA-MM": IPCA do mês %}, fonte) até o mês `ate` (padrão: mês atual).
    Meses que o IBGE ainda não divulgou repetem a média dos 12 últimos meses conhecidos."""
    ate = ate or datetime.utcnow().strftime("%Y-%m")
    cache = db.get(InflacaoCache, "ipca_mensal")
    mensais: dict[str, float] = {}
    fonte = ""
    if cache and cache.anuais_json and datetime.utcnow() - cache.updated_at < VALIDADE:
        mensais, fonte = json.loads(cache.anuais_json), cache.fonte or "Banco Central (SGS 433)"
    else:
        try:
            mensais = mensais_por_chave(_baixar_sgs())
        except Exception:
            mensais = {}
        if mensais:
            fonte = "Banco Central (SGS 433)"
            if cache is None:
                cache = InflacaoCache(indice="ipca_mensal")
                db.add(cache)
            cache.anuais_json = json.dumps(mensais)
            cache.fonte = fonte
            cache.updated_at = datetime.utcnow()
            db.commit()
        elif cache and cache.anuais_json:
            mensais, fonte = json.loads(cache.anuais_json), cache.fonte or "Banco Central (SGS 433)"

    if not mensais:
        return mensais_da_tabela(ate), "Tabela IBGE embutida, repartida por mês (Banco Central indisponível)"

    # Completa os meses ainda não divulgados com a média geométrica dos últimos 12
    ultimos = [mensais[k] for k in sorted(mensais)[-12:]]
    fator = 1.0
    for v in ultimos:
        fator *= 1 + v / 100
    media = (fator ** (1 / len(ultimos)) - 1) * 100
    ano, mes = (int(p) for p in max(mensais).split("-"))
    while f"{ano:04d}-{mes:02d}" < ate:
        mes += 1
        if mes > 12:
            ano, mes = ano + 1, 1
        mensais[f"{ano:04d}-{mes:02d}"] = round(media, 4)
    return mensais, fonte


def ipca_anual(db: Session) -> tuple[dict[int, float], str]:
    """Devolve ({ano: IPCA %}, fonte). Cache de 24 h; sem Banco Central, a tabela fixa."""
    cache = db.get(InflacaoCache, "ipca")
    if cache and cache.anuais_json and datetime.utcnow() - cache.updated_at < VALIDADE:
        return {int(a): v for a, v in json.loads(cache.anuais_json).items()}, cache.fonte or "Banco Central"

    try:
        anuais = _baixar_bcb()
    except Exception:
        anuais = {}

    if anuais:
        # Anos que o BC ainda não fechou mas a tabela tem (não deve ocorrer) ficam com a tabela
        dados = IPCA_ANUAL | anuais
        fonte = "Banco Central (SGS 433)"
        if cache is None:
            cache = InflacaoCache(indice="ipca")
            db.add(cache)
        cache.anuais_json = json.dumps(dados)
        cache.fonte = fonte
        cache.updated_at = datetime.utcnow()
        db.commit()
        return dados, fonte

    # Sem resposta: usa o último download, mesmo vencido, e senão a tabela fixa
    if cache and cache.anuais_json:
        return {int(a): v for a, v in json.loads(cache.anuais_json).items()}, cache.fonte or "Banco Central"
    return dict(IPCA_ANUAL), "Tabela IBGE embutida (Banco Central indisponível)"


# ---------------------------------------------------------------- Inflação esperada (Focus)

# Pesquisa Focus do Banco Central: mediana das projeções do mercado para o IPCA de cada ano.
# API aberta (Olinda), sem login. Cache de 24 h no SQLite (indice = "ipca_focus").
URL_FOCUS = (
    "https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoAnuais"
)

# Usado se o Banco Central não responder: Focus divulgado em 21/12/2026 (atualizar de vez em quando)
FOCUS_DATA_PADRAO = "2026-12-21"
FOCUS_PADRAO: dict[int, float] = {2026: 5.20, 2027: 5.38, 2028: 4.07, 2029: 4.00}


def _baixar_focus() -> tuple[dict[int, float], str]:
    resposta = httpx.get(
        URL_FOCUS,
        params={
            "$top": "100",
            "$filter": "Indicador eq 'IPCA' and baseCalculo eq 0",
            "$orderby": "Data desc",
            "$format": "json",
            "$select": "Data,DataReferencia,Mediana",
        },
        timeout=20,
    )
    resposta.raise_for_status()
    linhas = resposta.json().get("value", [])
    if not linhas:
        return {}, ""
    data = max(l["Data"] for l in linhas)
    medianas = {
        int(l["DataReferencia"]): float(l["Mediana"])
        for l in linhas
        if l["Data"] == data and l.get("Mediana") is not None
    }
    return medianas, data


def ipca_esperado(db: Session) -> tuple[dict[int, float], str]:
    """({ano: IPCA esperado %}, fonte) pela mediana do Focus mais recente."""
    cache = db.get(InflacaoCache, "ipca_focus")
    if cache and cache.anuais_json and datetime.utcnow() - cache.updated_at < VALIDADE:
        return {int(a): v for a, v in json.loads(cache.anuais_json).items()}, cache.fonte or "Focus"

    try:
        medianas, data = _baixar_focus()
    except Exception:
        medianas, data = {}, ""

    if medianas:
        dia = datetime.strptime(data[:10], "%Y-%m-%d").strftime("%d/%m/%Y")
        fonte = f"Focus do Banco Central de {dia} (mediana)"
        if cache is None:
            cache = InflacaoCache(indice="ipca_focus")
            db.add(cache)
        cache.anuais_json = json.dumps(medianas)
        cache.fonte = fonte
        cache.updated_at = datetime.utcnow()
        db.commit()
        return medianas, fonte

    if cache and cache.anuais_json:
        return {int(a): v for a, v in json.loads(cache.anuais_json).items()}, cache.fonte or "Focus"
    dia = datetime.strptime(FOCUS_DATA_PADRAO, "%Y-%m-%d").strftime("%d/%m/%Y")
    return dict(FOCUS_PADRAO), f"Focus de {dia} embutido (Banco Central indisponível)"


def inflacao_por_ano_futuro(esperado: dict[int, float], primeiro_ano: int, anos: int) -> list[float]:
    """IPCA esperado (%) de cada um dos `anos` anos a partir de `primeiro_ano`. Depois do último
    ano do Focus, repete o último (a projeção de longo prazo do mercado)."""
    if not esperado:
        return []
    ultimo = max(esperado)
    return [esperado.get(a, esperado[ultimo] if a > ultimo else esperado[min(esperado)])
            for a in range(primeiro_ano, primeiro_ano + anos)]
