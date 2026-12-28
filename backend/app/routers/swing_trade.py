import time
from datetime import date
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.stock import HistoricoDiario
from app.schemas.stock import (
    SwingAvaliacaoResponse,
    SwingAvaliarRequest,
    SwingDetalheResponse,
    SwingRankingResponse,
    SwingStatusResponse,
    SwingTesteResponse,
)
from app.services import swing_trade as svc

router = APIRouter(prefix="/swing-trade", tags=["Swing trade"])

Vol = Literal["recente", "historica"]


@router.get("/status", response_model=SwingStatusResponse)
def get_status(db: Session = Depends(get_db)):
    status = svc.get_status()
    status["cached_count"] = db.query(HistoricoDiario).count()
    _, ultima = svc.versao(db)
    status["last_updated"] = ultima.isoformat() if ultima else None
    ibov = db.get(HistoricoDiario, svc.IBOV)
    status["ultima_data"] = ibov.fim if ibov else None
    return status


@router.post("/refresh", status_code=202)
async def trigger_refresh(background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    """Baixa 5 anos de cotações diárias de todas as ações do screener (e do Ibovespa)."""
    if svc.get_status()["running"]:
        return {"message": "Atualização já em andamento"}
    background_tasks.add_task(svc.atualizar, db)
    return {"message": "Atualização iniciada em background"}


@router.get("/ranking", response_model=SwingRankingResponse)
def ranking(
    horizonte: int = Query(21, ge=1, le=126, description="Pregões simulados (21 ≈ 1 mês)"),
    anos: float = Query(2, ge=0.5, le=5, description="Anos de histórico diário usados"),
    vol: Vol = Query("recente", description="recente = ajusta os dias à volatilidade de hoje"),
    alvo: float = Query(5, gt=0, le=100, description="Alvo de ganho (%)"),
    stop: float = Query(5, gt=0, le=99, description="Stop de perda (%)"),
    semente: int = Query(0, ge=0),
    data_base: date | None = Query(None, description="Simular como se fosse esta data (teste no passado)"),
    valor: float | None = Query(None, gt=0, le=1e9, description="R$ do trade: lucro, imposto e líquido em R$"),
    outras_vendas: float = Query(0, ge=0, description="Outras vendas de ações no mês (R$), para a isenção de R$ 20 mil"),
    custo_pct: float = Query(0.03, ge=0, le=5, description="Custos por ordem (% do valor): emolumentos + corretagem"),
    corretagem: float = Query(0, ge=0, le=1000, description="Corretagem fixa por ordem (R$)"),
    db: Session = Depends(get_db),
):
    """Monte Carlo de curto prazo de cada ação (sozinha), para filtrar e ranquear na tela."""
    inicio = time.perf_counter()
    trade = svc.Trade(valor, outras_vendas, custo_pct, corretagem) if valor else None
    itens = svc.ranking(db, horizonte, anos, vol == "recente", alvo, stop, semente, data_base, trade)
    print(f"[swing-trade] {len(itens)} ações em {time.perf_counter() - inicio:.1f}s")
    return SwingRankingResponse(
        horizonte=horizonte, anos=anos, vol=vol, alvo=alvo, stop=stop, semente=semente,
        simulacoes=svc.SIMULACOES, data_base=data_base.isoformat() if data_base else None,
        valor=valor, outras_vendas=outras_vendas, custo_pct=custo_pct, corretagem=corretagem,
        aliquota_ir=svc.ALIQUOTA_IR * 100, limite_isencao=svc.LIMITE_ISENCAO,
        com_historico=db.query(HistoricoDiario).count(), itens=itens,
    )


@router.get("/acao/{ticker}", response_model=SwingDetalheResponse)
def detalhe(
    ticker: str,
    horizonte: int = Query(21, ge=1, le=126),
    anos: float = Query(2, ge=0.5, le=5),
    vol: Vol = Query("recente"),
    semente: int = Query(0, ge=0),
    data_base: date | None = Query(None),
    db: Session = Depends(get_db),
):
    res = svc.detalhe(db, ticker.upper(), horizonte, anos, vol == "recente", semente, data_base)
    if res is None:
        raise HTTPException(404, "Sem histórico diário suficiente para esta ação")
    return res


@router.post("/avaliar", response_model=SwingAvaliacaoResponse)
def avaliar(req: SwingAvaliarRequest, db: Session = Depends(get_db)):
    """Compara as previsões de um CSV baixado na aba com o que aconteceu depois."""
    return svc.avaliar(db, [p.model_dump() for p in req.previsoes], req.top)


@router.get("/teste-passado", response_model=SwingTesteResponse)
def teste_passado(
    meses: int = Query(12, ge=1, le=36),
    horizonte: int = Query(21, ge=1, le=126),
    anos: float = Query(2, ge=0.5, le=4),
    vol: Vol = Query("recente"),
    alvo: float = Query(5, gt=0, le=100),
    stop: float = Query(5, gt=0, le=99),
    volume_minimo: float = Query(1_000_000, ge=0, description="Volume médio diário mínimo (R$) na data base"),
    top: int = Query(20, ge=1, le=200),
    db: Session = Depends(get_db),
):
    """Para cada um dos últimos meses, simula só com o passado de então e confere o que aconteceu."""
    inicio = time.perf_counter()
    res = svc.teste_passado(db, meses, horizonte, anos, vol == "recente", alvo, stop, volume_minimo, top)
    print(f"[swing-trade] teste no passado em {time.perf_counter() - inicio:.1f}s")
    return res
