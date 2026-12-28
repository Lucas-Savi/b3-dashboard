from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas.stock import (
    AportesRequest,
    AportesResponse,
    CarteiraRequest,
    CarteiraResponse,
    OtimizacaoAportesResponse,
)
from app.services import carteira as svc
from app.services import inflacao as inflacao_svc

router = APIRouter(prefix="/carteira", tags=["Carteira recomendada"])


def _inflacao_futura(db: Session, horizonte: int, fixa: float | None) -> tuple[list[float], str]:
    """IPCA esperado de cada ano da projeção: o valor fixo informado na tela, ou o Focus."""
    if fixa is not None:
        return [fixa] * horizonte, "Informada por você"
    esperado, fonte = inflacao_svc.ipca_esperado(db)
    return inflacao_svc.inflacao_por_ano_futuro(esperado, datetime.now().year + 1, horizonte), fonte


@router.post("/analisar", response_model=CarteiraResponse)
def analisar_carteira(req: CarteiraRequest, db: Session = Depends(get_db)):
    """Rentabilidade esperada, risco e previsibilidade dos dividendos das ações escolhidas."""
    ipca, _ = inflacao_svc.ipca_anual(db)
    futura, fonte = _inflacao_futura(db, req.horizonte, req.inflacao)
    resultado = svc.analisar(
        db, [(i.ticker, i.peso or 0.0) for i in req.itens], ipca, req.anos, req.valor,
        horizonte=req.horizonte, inflacao_futura=futura, semente=req.semente,
    )
    return resultado | {"fonte_inflacao_esperada": fonte}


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
    inflacao: float | None = Query(None, ge=-5, le=50, description="IPCA esperado fixo (% a.a.); vazio = Focus"),
    semente: int = Query(0, ge=0, description="Semente das simulações de Monte Carlo"),
    db: Session = Depends(get_db),
):
    """Monta a carteira pela estratégia escolhida, sobre o cache do screener."""
    ipca, _ = inflacao_svc.ipca_anual(db)
    futura, fonte = _inflacao_futura(db, horizonte, inflacao)
    resultado = svc.montar(
        db, estrategia, ipca, n=n, max_por_setor=max_por_setor, recorrencia_min=recorrencia_min,
        dy_min=dy_min, apenas_graham=apenas_graham, anos=anos, valor=valor, horizonte=horizonte,
        inflacao_futura=futura, semente=semente,
    )
    return resultado | {"fonte_inflacao_esperada": fonte}


@router.post("/aportes", response_model=AportesResponse)
def simular_aportes(req: AportesRequest, db: Session = Depends(get_db)):
    """Aportes mensais divididos entre as ações pelos % escolhidos: cenário base e Monte Carlo."""
    ipca, _ = inflacao_svc.ipca_anual(db)
    futura, fonte = _inflacao_futura(db, req.horizonte, req.inflacao)
    resultado = svc.simular_aportes(
        db,
        [(i.ticker, i.valor or 0.0, i.pct_aporte) for i in req.itens],
        req.aporte_mensal,
        ipca,
        anos=req.anos,
        horizonte=req.horizonte,
        inflacao_futura=futura,
        corrigir_aporte=req.corrigir_aporte,
        semente=req.semente,
    )
    return resultado | {"fonte_inflacao_esperada": fonte}


@router.post("/aportes/otimizar", response_model=OtimizacaoAportesResponse)
def otimizar_aportes(req: AportesRequest, db: Session = Depends(get_db)):
    """% do aporte por ação que maximiza o patrimônio final mediano do Monte Carlo (teto de 40%)."""
    ipca, _ = inflacao_svc.ipca_anual(db)
    futura, _ = _inflacao_futura(db, req.horizonte, req.inflacao)
    return svc.simular_aportes(
        db,
        [(i.ticker, i.valor or 0.0, i.pct_aporte) for i in req.itens],
        req.aporte_mensal,
        ipca,
        anos=req.anos,
        horizonte=req.horizonte,
        inflacao_futura=futura,
        corrigir_aporte=req.corrigir_aporte,
        semente=req.semente,
        otimizar=True,
    )
