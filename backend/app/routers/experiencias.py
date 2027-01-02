import time

from fastapi import APIRouter, BackgroundTasks, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.stock import CvmDemonstrativo, HistoricoMensal
from app.schemas.stock import ExperienciasResponse, ExperienciasStatusResponse
from app.services import experiencias as svc
from app.services import inflacao as inflacao_svc

router = APIRouter(prefix="/experiencias", tags=["Experiências de Graham"])


@router.get("/status", response_model=ExperienciasStatusResponse)
def get_status(db: Session = Depends(get_db)):
    status = svc.get_status()
    status["cached_count"] = db.query(HistoricoMensal).count()
    status["empresas_cvm"] = db.query(CvmDemonstrativo.cnpj).distinct().count()
    _, ultima, _ = svc.versao(db)
    status["last_updated"] = ultima.isoformat() if ultima else None
    return status


@router.post("/refresh", status_code=202)
async def trigger_refresh(background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    """Baixa o histórico mensal (Yahoo, desde 2000) e as DFPs da CVM (desde 2009)."""
    if svc.get_status()["running"]:
        return {"message": "Atualização já em andamento"}
    background_tasks.add_task(svc.atualizar, db)
    return {"message": "Atualização iniciada em background"}


@router.get("/", response_model=ExperienciasResponse)
def experiencias(
    n: int = Query(30, ge=5, le=60, description="Ações por carteira (Graham usou 30)"),
    prazo: int = Query(3, ge=1, le=10, description="Anos de cada experiência (Graham: 3, de 1968 a 1971)"),
    volume_minimo: float = Query(1_000_000, ge=0, description="Volume financeiro médio mínimo (R$/dia)"),
    semente: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    """Repete as 8 experiências de Graham em todo fim de junho com dados e compara com o mercado."""
    ipca, _ = inflacao_svc.ipca_mensal(db)
    inicio = time.perf_counter()
    resultado = svc.analisar(db, ipca, n=n, prazo=prazo, volume_minimo=volume_minimo, semente=semente)
    print(f"[experiencias] {len(resultado['anos'])} anos em {time.perf_counter() - inicio:.1f}s")
    return resultado
