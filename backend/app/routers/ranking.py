from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas.stock import DividendRankingEntry
from app.services import ranking as ranking_svc

router = APIRouter(prefix="/ranking", tags=["Ranking de Dividendos"])


@router.get("/dividendos", response_model=list[DividendRankingEntry])
def get_ranking_dividendos(
    apenas_graham: bool = True,
    pl_max: float | None = None,
    dy_min: float | None = None,
    recorrencia_min: float | None = None,
    rentabilidade_5a_min: float | None = None,
    rentabilidade_anual_min: float | None = None,
    db: Session = Depends(get_db),
):
    """Usa os dados do screener em cache; atualize-os em POST /api/screener/refresh."""
    itens = ranking_svc.ranking_dividendos(
        db,
        apenas_graham=apenas_graham,
        pl_max=pl_max,
        dy_min=dy_min,
        recorrencia_min=recorrencia_min,
        rentabilidade_5a_min=rentabilidade_5a_min,
        rentabilidade_anual_min=rentabilidade_anual_min,
    )
    resposta = []
    for item in itens:
        e = item["entry"]
        campos = {k: v for k, v in e.__dict__.items() if not k.startswith("_") and k != "updated_at"}
        resposta.append(
            DividendRankingEntry(
                **campos,
                updated_at=e.updated_at.isoformat() if e.updated_at else None,
                posicao=item["posicao"],
                dy_base=item["dy_base"],
                nota_dy=item["nota_dy"],
                nota_rentabilidade=item["nota_rentabilidade"],
                nota=item["nota"],
            )
        )
    return resposta
