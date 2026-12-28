import math
import time
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.stock import ScreenerEntry
from app.routers.carteira import _inflacao_futura
from app.schemas.stock import MonteCarloRankingResponse
from app.services import inflacao as inflacao_svc
from app.services import monte_carlo_ranking as svc

router = APIRouter(prefix="/monte-carlo", tags=["Monte Carlo"])


@router.get("/ranking", response_model=MonteCarloRankingResponse)
def ranking_monte_carlo(
    anos: int = Query(30, ge=5, le=30, description="Anos de história usados (30 = todo o histórico)"),
    horizonte: int = Query(10, ge=1, le=40),
    inflacao: float | None = Query(None, ge=-5, le=50, description="IPCA esperado fixo (% a.a.); vazio = Focus"),
    semente: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    """Simula cada ação do cache do screener sozinha (Monte Carlo) e devolve os resultados para ranquear."""
    ipca, _ = inflacao_svc.ipca_anual(db)
    futura, fonte = _inflacao_futura(db, horizonte, inflacao)
    inicio = time.perf_counter()
    itens = svc.ranking(db, ipca, futura, anos=anos, horizonte=horizonte, semente=semente)
    print(f"[monte-carlo] {len(itens)} ações em {time.perf_counter() - inicio:.1f}s")
    inflacao_aa = math.prod(1 + i / 100 for i in futura) ** (1 / len(futura)) - 1 if futura else 0.0
    return MonteCarloRankingResponse(
        anos=anos,
        horizonte=horizonte,
        simulacoes=svc.SIMULACOES,
        semente=semente,
        ultimo_ano=datetime.now().year - 1,
        inflacao_esperada_anual=round(inflacao_aa * 100, 2),
        fonte_inflacao_esperada=fonte,
        com_historico=db.query(ScreenerEntry).filter(ScreenerEntry.retornos_json.isnot(None)).count(),
        itens=itens,
    )
