"""
Retorno real dos setores da B3 em cada governo federal, e se algum setor depende do lado político.

Dados: os mesmos índices setoriais da aba "Setores" (média simples dos retornos diários ajustados
por proventos e desdobramentos, histórico do Yahoo desde 2000) e o IPCA mensal do Banco Central.

1. Retorno real diário = (1 + retorno do dia) / (1 + IPCA do dia) − 1, com o IPCA de cada mês
   repartido por igual (juros compostos) entre os pregões do mês.
   Na medida "vs_ibov", o setor é comparado com o Ibovespa em vez do IPCA:
   (1 + setor) / (1 + Ibovespa) − 1. Assim sobra só o que o setor fez de diferente da bolsa.
2. Por mandato: retorno real acumulado e médio ao ano (composto). Um setor só entra num mandato
   se tem cotação em pelo menos metade dele.
3. Esquerda × direita: cada mandato é classificado (classificação editável em GOVERNOS e na tela).
   - retorno a.a. de todos os mandatos de cada lado, encadeados;
   - correlação, entre os mandatos, do retorno a.a. do setor com "direita = 1, esquerda = 0"
     (+1: sempre melhor na direita; −1: sempre melhor na esquerda; perto de 0: sem relação);
   - p-valor por permutação exata: em quantas das formas de sortear os rótulos entre os mandatos
     a diferença de médias (direita − esquerda) é tão grande quanto a real. Com só ~8 mandatos,
     isto é o máximo de evidência possível e o p-valor nunca fica muito pequeno.
4. Antifragilidade (no sentido de "aguenta qualquer governo"): pior mandato, quantos mandatos
   acima da inflação (ou do Ibovespa) e um selo para quem foi positivo em todos e não tem
   relação clara com o lado.

Limites: poucos mandatos, que coincidem com ciclos de commodities, juros e crises (2008, 2015-16,
2020); o resultado mostra associação, não causa. Só entram empresas listadas hoje (as que
quebraram ou fecharam o capital não têm cotação no Yahoo), o que infla os retornos antigos.
"""

from itertools import combinations

import numpy as np
import pandas as pd

from app.services.correlacao import IBOVESPA

LADOS = ("esquerda", "direita", "fora")

# fim = último dia do mandato. Temer assumiu interinamente em 12/05/2016 (afastamento de Dilma).
GOVERNOS: list[dict] = [
    {
        "id": "fhc2", "presidente": "FHC", "mandato": "FHC (2º mandato)", "partido": "PSDB",
        "inicio": "1999-01-01", "fim": "2002-12-31", "espectro": "Centro-direita", "lado": "direita",
    },
    {
        "id": "lula1", "presidente": "Lula", "mandato": "Lula 1", "partido": "PT",
        "inicio": "2003-01-01", "fim": "2006-12-31", "espectro": "Esquerda", "lado": "esquerda",
    },
    {
        "id": "lula2", "presidente": "Lula", "mandato": "Lula 2", "partido": "PT",
        "inicio": "2007-01-01", "fim": "2010-12-31", "espectro": "Esquerda", "lado": "esquerda",
    },
    {
        "id": "dilma1", "presidente": "Dilma", "mandato": "Dilma 1", "partido": "PT",
        "inicio": "2011-01-01", "fim": "2014-12-31", "espectro": "Esquerda", "lado": "esquerda",
    },
    {
        "id": "dilma2", "presidente": "Dilma", "mandato": "Dilma 2", "partido": "PT",
        "inicio": "2015-01-01", "fim": "2016-05-11", "espectro": "Esquerda", "lado": "esquerda",
    },
    {
        "id": "temer", "presidente": "Temer", "mandato": "Temer", "partido": "MDB",
        "inicio": "2016-05-12", "fim": "2018-12-31", "espectro": "Centro-direita", "lado": "direita",
    },
    {
        "id": "bolsonaro", "presidente": "Bolsonaro", "mandato": "Bolsonaro", "partido": "PL",
        "inicio": "2019-01-01", "fim": "2022-12-31", "espectro": "Direita", "lado": "direita",
    },
    {
        "id": "lula3", "presidente": "Lula", "mandato": "Lula 3", "partido": "PT",
        "inicio": "2023-01-01", "fim": "2026-12-31", "espectro": "Esquerda", "lado": "esquerda",
    },
]

MEDIDAS = ("real", "vs_ibov")

# Um setor entra no mandato se tem cotação em pelo menos esta fração dele
COBERTURA_MINIMA = 0.5
# Abaixo deste p-valor, o setor é marcado como "melhor na esquerda/direita"
P_SIGNIFICATIVO = 0.10
# Mínimo de mandatos para o selo de antifrágil
MIN_MANDATOS_ANTIFRAGIL = 5


def _r(valor: float | None, casas: int = 2) -> float | None:
    return None if valor is None or not np.isfinite(valor) else round(float(valor), casas)


def _anualizar(fator: float, anos: float) -> float | None:
    if anos <= 0 or fator <= 0:
        return None
    return (fator ** (1 / anos) - 1) * 100


def inflacao_diaria(datas: pd.DatetimeIndex, ipca_mensal: dict[str, float]) -> pd.Series:
    """IPCA de cada pregão: o do mês repartido por igual (composto) entre os pregões do mês."""
    meses = datas.strftime("%Y-%m")
    pregoes = pd.Series(1, index=datas).groupby(meses).transform("count")
    taxa_mes = pd.Series([ipca_mensal.get(m, np.nan) for m in meses], index=datas) / 100
    return (1 + taxa_mes) ** (1 / pregoes) - 1


def retornos_ajustados(retornos: pd.DataFrame, ipca_mensal: dict[str, float], medida: str) -> pd.DataFrame:
    """Retornos diários reais (descontado o IPCA) ou relativos ao Ibovespa."""
    if medida not in MEDIDAS:
        raise ValueError(f"medida inválida: {medida}")
    if medida == "vs_ibov":
        if IBOVESPA not in retornos.columns:
            raise ValueError("Ibovespa sem histórico em cache")
        ibov = retornos[IBOVESPA]
        setores = retornos.drop(columns=[IBOVESPA])
        # Dia sem Ibovespa: o setor fica sem dado nesse dia
        return (1 + setores).div(1 + ibov, axis=0) - 1
    inflacao = inflacao_diaria(retornos.index, ipca_mensal)
    return (1 + retornos).div(1 + inflacao, axis=0) - 1


def classificar(lados: dict[str, str] | None = None) -> list[dict]:
    """GOVERNOS com o lado de cada mandato trocado pelo informado em `lados` ({id: lado})."""
    lados = lados or {}
    return [g | {"lado": lados.get(g["id"], g["lado"])} for g in GOVERNOS]


def _janela(governo: dict, inicio_dados: pd.Timestamp, fim_dados: pd.Timestamp) -> tuple[pd.Timestamp, pd.Timestamp] | None:
    ini = max(pd.Timestamp(governo["inicio"]), inicio_dados)
    fim = min(pd.Timestamp(governo["fim"]), fim_dados)
    return (ini, fim) if fim > ini else None


def _por_mandato(serie: pd.Series, ini: pd.Timestamp, fim: pd.Timestamp) -> dict | None:
    trecho = serie[(serie.index >= ini) & (serie.index <= fim)].dropna()
    if trecho.empty:
        return None
    # O setor pode começar no meio do mandato: conta só do primeiro pregão dele em diante
    comeco = max(ini, trecho.index.min() - pd.Timedelta(days=1))
    anos = (fim - comeco).days / 365.25
    cobertura = anos / ((fim - ini).days / 365.25)
    if cobertura < COBERTURA_MINIMA:
        return None
    fator = float(np.prod(1 + trecho.values))
    return {"fator": fator, "anos": anos, "cobertura": cobertura}


def teste_permutacao(valores: list[float], direita: list[bool]) -> float | None:
    """p-valor bicaudal exato da diferença de médias direita − esquerda, sorteando os rótulos."""
    n, k = len(valores), sum(direita)
    if k < 2 or n - k < 2:
        return None
    v = np.array(valores)
    total = v.sum()

    def diferenca(idx: tuple[int, ...]) -> float:
        soma_d = v[list(idx)].sum()
        return soma_d / k - (total - soma_d) / (n - k)

    observada = abs(diferenca(tuple(i for i, d in enumerate(direita) if d)))
    sorteios = [abs(diferenca(idx)) for idx in combinations(range(n), k)]
    return sum(1 for s in sorteios if s >= observada - 1e-9) / len(sorteios)


def _correlacao(valores: list[float], direita: list[bool]) -> float | None:
    if len(valores) < 3 or len(set(direita)) < 2 or np.std(valores) == 0:
        return None
    return float(np.corrcoef(valores, np.array(direita, dtype=float))[0, 1])


def analisar(
    retornos: pd.DataFrame,
    contagem: pd.DataFrame,
    ipca_mensal: dict[str, float],
    medida: str = "real",
    lados: dict[str, str] | None = None,
) -> dict:
    governos = classificar(lados)
    ajustados = retornos_ajustados(retornos, ipca_mensal, medida)
    if ajustados.empty:
        return {"governos": [], "setores": []}
    inicio_dados, fim_dados = retornos.index.min(), retornos.index.max()

    janelas = {g["id"]: _janela(g, inicio_dados, fim_dados) for g in governos}
    governos = [g for g in governos if janelas[g["id"]] is not None]

    # Contexto de cada mandato: IPCA e Ibovespa (nominal) no período coberto pelos dados
    inflacao = inflacao_diaria(retornos.index, ipca_mensal)
    ibov_real = (1 + retornos[IBOVESPA]) / (1 + inflacao) - 1 if IBOVESPA in retornos.columns else None
    resumo_governos = []
    for g in governos:
        ini, fim = janelas[g["id"]]
        anos = (fim - ini).days / 365.25
        dentro = (retornos.index >= ini) & (retornos.index <= fim)
        ipca_aa = _anualizar(float(np.prod(1 + inflacao[dentro].dropna().values)), anos)
        ibov_aa = None
        ibov_real_aa = None
        if ibov_real is not None:
            ibov = _por_mandato(retornos[IBOVESPA], ini, fim)
            real = _por_mandato(ibov_real, ini, fim)
            ibov_aa = _anualizar(ibov["fator"], ibov["anos"]) if ibov else None
            ibov_real_aa = _anualizar(real["fator"], real["anos"]) if real else None
        resumo_governos.append(
            g
            | {
                "inicio_dados": ini.strftime("%Y-%m-%d"),
                "fim_dados": fim.strftime("%Y-%m-%d"),
                "anos": _r(anos),
                "parcial": ini > pd.Timestamp(g["inicio"]) or fim < pd.Timestamp(g["fim"]),
                "ipca_aa": _r(ipca_aa),
                "ibovespa_aa": _r(ibov_aa),
                "ibovespa_real_aa": _r(ibov_real_aa),
            }
        )

    setores = []
    for coluna in ajustados.columns:
        serie = ajustados[coluna]
        mandatos = []
        for g in governos:
            ini, fim = janelas[g["id"]]
            m = _por_mandato(serie, ini, fim)
            if m is None:
                mandatos.append({"governo": g["id"], "retorno_aa": None, "acumulado": None, "acoes": None, "cobertura": None})
                continue
            acoes = None
            if coluna in contagem.columns:
                c = contagem[coluna]
                c = c[(c.index >= ini) & (c.index <= fim)].dropna()
                acoes = float(c.mean()) if not c.empty else None
            m["governo"] = g["id"]
            m["lado"] = g["lado"]
            m["retorno_aa"] = _anualizar(m["fator"], m["anos"])
            m["acoes"] = acoes
            mandatos.append(m)

        com_dado = [m for m in mandatos if m["retorno_aa"] is not None]
        if not com_dado:
            continue

        # Ranking do setor dentro de cada mandato é feito depois, com todos os setores
        por_lado = {}
        for lado in ("esquerda", "direita"):
            do_lado = [m for m in com_dado if m["lado"] == lado]
            fator = float(np.prod([m["fator"] for m in do_lado])) if do_lado else None
            anos = sum(m["anos"] for m in do_lado)
            por_lado[lado] = {
                "retorno_aa": _r(_anualizar(fator, anos)) if fator is not None else None,
                "mandatos": len(do_lado),
                "anos": _r(anos),
            }

        teste = [m for m in com_dado if m["lado"] in ("esquerda", "direita")]
        valores = [m["retorno_aa"] for m in teste]
        direita = [m["lado"] == "direita" for m in teste]
        p_valor = teste_permutacao(valores, direita)
        correlacao = _correlacao(valores, direita)
        media_d = np.mean([v for v, d in zip(valores, direita) if d]) if any(direita) else None
        media_e = np.mean([v for v, d in zip(valores, direita) if not d]) if not all(direita) else None
        diferenca = media_d - media_e if media_d is not None and media_e is not None else None

        if p_valor is None:
            veredito = "dados insuficientes"
        elif p_valor < P_SIGNIFICATIVO:
            veredito = "melhor na direita" if (diferenca or 0) > 0 else "melhor na esquerda"
        else:
            veredito = "sem relação clara"

        retornos_aa = [m["retorno_aa"] for m in com_dado]
        positivos = sum(1 for v in retornos_aa if v > 0)
        antifragil = (
            len(com_dado) >= MIN_MANDATOS_ANTIFRAGIL
            and positivos == len(com_dado)
            and veredito == "sem relação clara"
        )

        fator_total = float(np.prod([m["fator"] for m in com_dado]))
        anos_total = sum(m["anos"] for m in com_dado)

        setores.append(
            {
                "setor": coluna,
                "referencia": coluna == IBOVESPA,
                "mandatos": [
                    {
                        "governo": m["governo"],
                        "retorno_aa": _r(m["retorno_aa"]),
                        "acumulado": _r((m["fator"] - 1) * 100) if m.get("fator") is not None else None,
                        "acoes": _r(m["acoes"], 1),
                        "cobertura": _r(m["cobertura"], 2),
                        "posicao": None,
                    }
                    for m in mandatos
                ],
                "retorno_aa_total": _r(_anualizar(fator_total, anos_total)),
                "esquerda": por_lado["esquerda"],
                "direita": por_lado["direita"],
                "media_mandatos_esquerda": _r(media_e),
                "media_mandatos_direita": _r(media_d),
                "diferenca": _r(diferenca),
                "correlacao_direita": _r(correlacao, 3),
                "p_valor": _r(p_valor, 3),
                "veredito": veredito,
                "pior_mandato": _r(min(retornos_aa)),
                "melhor_mandato": _r(max(retornos_aa)),
                "mandatos_positivos": positivos,
                "mandatos_com_dado": len(com_dado),
                "antifragil": antifragil,
            }
        )

    # Posição de cada setor em cada mandato (1 = melhor), sem contar o Ibovespa
    for i, g in enumerate(governos):
        ordem = sorted(
            (s for s in setores if not s["referencia"] and s["mandatos"][i]["retorno_aa"] is not None),
            key=lambda s: -s["mandatos"][i]["retorno_aa"],
        )
        for pos, s in enumerate(ordem, start=1):
            s["mandatos"][i]["posicao"] = pos
        resumo_governos[i]["setores_com_dado"] = len(ordem)

    setores.sort(key=lambda s: (s["referencia"], -(s["pior_mandato"] if s["pior_mandato"] is not None else -1e9)))
    return {"governos": resumo_governos, "setores": setores}
