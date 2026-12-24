from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas.stock import GovernosResponse
from app.services import correlacao, governos as svc
from app.services.inflacao import ipca_mensal

router = APIRouter(prefix="/governos", tags=["Setores × governos"])


def _ler_lados(lados: str | None) -> dict[str, str]:
    """"temer:fora,fhc2:direita" → {"temer": "fora", "fhc2": "direita"}."""
    ids = {g["id"] for g in svc.GOVERNOS}
    resultado: dict[str, str] = {}
    for item in (lados or "").split(","):
        if not item.strip():
            continue
        gid, _, lado = item.strip().partition(":")
        if gid not in ids or lado not in svc.LADOS:
            raise HTTPException(422, f"Classificação inválida: {item} (use id:esquerda|direita|fora)")
        resultado[gid] = lado
    return resultado


@router.get("/", response_model=GovernosResponse)
def get_governos(
    medida: Literal["real", "vs_ibov"] = "real",
    lados: str | None = None,
    db: Session = Depends(get_db),
):
    """Retorno real (ou contra o Ibovespa) de cada setor em cada mandato desde 2000, e se o setor
    vai melhor com governos de esquerda ou de direita. `lados` troca a classificação de mandatos,
    ex.: `temer:fora,fhc2:direita`. Usa o histórico da aba Setores (POST /api/correlacao/refresh)."""
    retornos, _ = correlacao.dados(db)
    if retornos.empty:
        raise HTTPException(404, "Sem histórico em cache: clique em Atualizar Dados na aba Setores")
    ipca, fonte = ipca_mensal(db, retornos.index.max().strftime("%Y-%m"))
    resultado = svc.analisar(retornos, correlacao.contagem(db), ipca, medida, _ler_lados(lados))
    return {"medida": medida, "fonte_inflacao": fonte, "p_significativo": svc.P_SIGNIFICATIVO, **resultado}
