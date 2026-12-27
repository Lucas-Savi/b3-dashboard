from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas.stock import CarteiraRequest, CarteiraResponse
from app.services import carteira as svc
from app.services import inflacao as inflacao_svc

router = APIRouter(prefix="/carteira", tags=["Carteira recomendada"])


@router.post("/analisar", response_model=CarteiraResponse)
def analisar_carteira(req: CarteiraRequest, db: Session = Depends(get_db)):
    """Rentabilidade esperada, risco e previsibilidade dos dividendos das ações escolhidas."""
    ipca, _ = inflacao_svc.ipca_anual(db)
    return svc.analisar(db, [(i.ticker, i.peso or 0.0) for i in req.itens], ipca, req.anos, req.valor, horizonte=req.horizonte)


@router.get("/montar", response_model=CarteiraResponse)
def montar_carteira(
    estrategia: Literal["rentabilidade", "risco", "recorrencia"] = "recorrencia",
    n: int = Query(10, ge=2, le=30),
    max_por_setor: int = Query(2, ge=1, le=30),
    recorrencia_min: float | None = 80.0,
    dy_min: float | None = 4.0,
    apenas_graham: bool = False,
    anos: int = Query(svc.ANOS_PADRAO, ge=5, le=svc.ANOS_MAX),
    valor: float | None = Query(None, gt=0),
    horizonte: int = Query(svc.HORIZONTE_PADRAO, ge=1, le=40),
    db: Session = Depends(get_db),
):
    """Monta a carteira pela estratégia escolhida, sobre o cache do screener."""
    ipca, _ = inflacao_svc.ipca_anual(db)
    return svc.montar(
        db, estrategia, ipca, n=n, max_por_setor=max_por_setor, recorrencia_min=recorrencia_min,
        dy_min=dy_min, apenas_graham=apenas_graham, anos=anos, valor=valor, horizonte=horizonte,
    )
