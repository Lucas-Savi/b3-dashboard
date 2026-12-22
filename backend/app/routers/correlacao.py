from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.stock import HistoricoPreco
from app.schemas.stock import (
    ComposicaoSetor,
    CorrelacaoResponse,
    CorrelacaoStatusResponse,
    MatrizCorrelacaoResponse,
    ParCorrelacaoResponse,
)
from app.services import correlacao as svc

router = APIRouter(prefix="/correlacao", tags=["Correlação de setores"])

Frequencia = Literal["diaria", "semanal", "mensal"]


@router.get("/status", response_model=CorrelacaoStatusResponse)
def get_status(db: Session = Depends(get_db)):
    status = svc.get_status()
    status["cached_count"] = db.query(HistoricoPreco).count()
    ultima = svc.ultima_atualizacao(db)
    status["last_updated"] = ultima.isoformat() if ultima else None
    return status


@router.post("/refresh", status_code=202)
async def trigger_refresh(background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    if svc.get_status()["running"]:
        return {"message": "Atualização já em andamento"}
    background_tasks.add_task(svc.atualizar_historicos, db)
    return {"message": "Atualização iniciada em background"}


@router.get("/setores", response_model=list[ComposicaoSetor])
def get_setores(db: Session = Depends(get_db)):
    _, composicao = svc.dados(db)
    return composicao


def _retornos(db: Session, frequencia: str, anos: float | None):
    retornos, _ = svc.dados(db)
    if retornos.empty:
        raise HTTPException(404, "Sem histórico em cache: clique em Atualizar dados (POST /api/correlacao/refresh)")
    return svc.agregar(retornos, frequencia, anos)


@router.get("/", response_model=CorrelacaoResponse)
def get_correlacao(
    base: str,
    frequencia: Frequencia = "semanal",
    anos: float | None = None,
    db: Session = Depends(get_db),
):
    """Compara o setor `base` com todos os outros. `anos` vazio = todo o histórico."""
    df = _retornos(db, frequencia, anos)
    if base not in df.columns:
        raise HTTPException(404, f"Setor sem dados: {base}")
    return {"base": base, "frequencia": frequencia, "anos": anos, "resultados": svc.analisar_base(df, base, frequencia)}


@router.get("/matriz", response_model=MatrizCorrelacaoResponse)
def get_matriz(frequencia: Frequencia = "semanal", anos: float | None = None, db: Session = Depends(get_db)):
    return svc.matriz(_retornos(db, frequencia, anos), frequencia)


@router.get("/par", response_model=ParCorrelacaoResponse)
def get_par(
    base: str,
    alvo: str,
    frequencia: Frequencia = "semanal",
    anos: float | None = None,
    db: Session = Depends(get_db),
):
    df = _retornos(db, frequencia, anos)
    for setor in (base, alvo):
        if setor not in df.columns:
            raise HTTPException(404, f"Setor sem dados: {setor}")
    return svc.detalhe_par(df, base, alvo, frequencia)
