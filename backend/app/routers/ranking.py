from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.stock import ScreenerEntry
from app.schemas.stock import DividendRankingEntry, InflacaoAno, RetornoRealEntry, RetornoRealResponse
from app.services import inflacao as inflacao_svc
from app.services import ranking as ranking_svc
from app.services import retorno_real as retorno_real_svc

router = APIRouter(prefix="/ranking", tags=["Rankings"])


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


@router.get("/retorno-real", response_model=RetornoRealResponse)
def get_ranking_retorno_real(
    anos: int = Query(retorno_real_svc.ANOS_PADRAO, ge=3, le=25),
    apenas_graham: bool = False,
    periodo_completo: bool = True,
    real_min: float | None = None,
    dividendos_min: float | None = None,
    db: Session = Depends(get_db),
):
    """
    Valorização + proventos dos últimos `anos` anos completos, descontado o IPCA de cada ano.
    Usa os dados do screener em cache (POST /api/screener/refresh) e o IPCA do Banco Central.
    """
    ipca, fonte = inflacao_svc.ipca_anual(db)
    ultimo_ano = datetime.now().year - 1
    itens = retorno_real_svc.ranking_retorno_real(
        db,
        ipca,
        anos=anos,
        apenas_graham=apenas_graham,
        periodo_completo=periodo_completo,
        real_min=real_min,
        dividendos_min=dividendos_min,
        ultimo_ano=ultimo_ano,
    )
    resposta = []
    for item in itens:
        e = item.pop("entry")
        resposta.append(
            RetornoRealEntry(
                ticker=e.ticker,
                company_name=e.company_name,
                sector=e.sector,
                price=e.price,
                pl=e.pl,
                pvpa=e.pvpa,
                aprovado_graham=bool(e.aprovado_graham),
                **item,
            )
        )
    return RetornoRealResponse(
        anos=anos,
        ultimo_ano=ultimo_ano,
        fonte_inflacao=fonte,
        com_historico=db.query(ScreenerEntry).filter(ScreenerEntry.retornos_json.isnot(None)).count(),
        inflacao=[
            InflacaoAno(ano=a, ipca=ipca[a]) for a in range(ultimo_ano - anos + 1, ultimo_ano + 1) if a in ipca
        ],
        itens=resposta,
    )
