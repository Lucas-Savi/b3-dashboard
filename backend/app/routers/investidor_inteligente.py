from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.stock import ScreenerEntry
from app.schemas.stock import InvestidorInteligenteEntry
from app.services import investidor_inteligente as livro

router = APIRouter(prefix="/investidor-inteligente", tags=["O Investidor Inteligente"])


@router.get("/", response_model=list[InvestidorInteligenteEntry])
def get_selecao(
    perfil: Literal["defensivo", "empreendedor", "netnet"] = "defensivo",
    receita_min: float = Query(livro.RECEITA_MIN_PADRAO, ge=0, description="Receita mínima em R$ (defensivo)"),
    minimo_criterios: int | None = Query(None, ge=0),
    db: Session = Depends(get_db),
):
    """
    Seleção pelos critérios de "O Investidor Inteligente" (Graham), sobre os dados do screener
    em cache. Atualize-os em POST /api/screener/refresh.
    """
    rows = db.query(ScreenerEntry).all()
    itens = livro.selecionar(rows, perfil=perfil, receita_min=receita_min, minimo_criterios=minimo_criterios)
    resposta = []
    for item in itens:
        e, ind = item["entry"], item["ind"]
        resposta.append(
            InvestidorInteligenteEntry(
                posicao=item["posicao"],
                ticker=e.ticker,
                company_name=e.company_name,
                sector=e.sector,
                price=e.price,
                pl=e.pl,
                pvpa=e.pvpa,
                dy_12m=e.dy_12m,
                receita=e.receita,
                liquidez=ind.liquidez,
                lpa_medio_3a=ind.lpa_medio_3a,
                pl_medio_3a=ind.pl_medio_3a,
                crescimento_lpa_anual=ind.crescimento_lpa_anual,
                vpa_tangivel=ind.vpa_tangivel,
                ncav_acao=ind.ncav_acao,
                anos_dividendos_seguidos=e.anos_dividendos_seguidos,
                lucros=ind.lucros,
                criterios=item["criterios"],
                atendidos=item["atendidos"],
                aplicaveis=item["aplicaveis"],
                aprovado=item["aprovado"],
                updated_at=e.updated_at.isoformat() if e.updated_at else None,
            )
        )
    return resposta
