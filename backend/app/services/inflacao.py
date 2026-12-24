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
    2000: 5.97, 2001: 7.67, 2002: 12.53, 2003: 9.30, 2004: 7.60,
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


def _baixar_bcb() -> dict[int, float]:
    resposta = httpx.get(
        URL_SGS_IPCA,
        params={"formato": "json", "dataInicial": "01/01/1995"},
        timeout=20,
    )
    resposta.raise_for_status()
    return acumular_por_ano(resposta.json())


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
