"""
Demonstrativos anuais oficiais da CVM (dados abertos, sem login), para a aba "Experiências de Graham".

- DFP (`dfp_cia_aberta_{ano}.zip`, desde 2010): DRE, balanço e composição do capital de cada empresa.
  Cada arquivo traz o ano de referência ("ÚLTIMO") e o anterior ("PENÚLTIMO"), então o de 2010 dá
  também 2009. Usa o consolidado e, sem ele, o individual.
- FCA (`fca_cia_aberta_{ano}.zip`): códigos de negociação (PETR4...) de cada CNPJ, para ligar as
  cotações do Yahoo aos números da CVM.

Os anos já processados não são baixados de novo, menos os dois últimos (a empresa pode reapresentar).
"""

import io
import json
import re
import zipfile
from datetime import datetime

import httpx
import pandas as pd
from sqlalchemy.orm import Session

from app.models.stock import CvmArquivo, CvmDemonstrativo, CvmTicker

URL_DFP = "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_{ano}.zip"
URL_FCA = "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/FCA/DADOS/fca_cia_aberta_{ano}.zip"
PRIMEIRO_ANO = 2010
ANOS_REBAIXAR = 2  # os últimos anos são baixados de novo a cada atualização

COLUNAS = [
    "CNPJ_CIA", "DT_REFER", "VERSAO", "DENOM_CIA", "ESCALA_MOEDA", "ORDEM_EXERC",
    "DT_FIM_EXERC", "CD_CONTA", "DS_CONTA", "VL_CONTA",
]


def _cnpj(v: object) -> str:
    return re.sub(r"\D", "", str(v or "")).zfill(14)


def _baixar(url: str) -> bytes | None:
    with httpx.Client(timeout=300, follow_redirects=True) as cliente:
        resposta = cliente.get(url)
    if resposta.status_code == 404:
        return None
    resposta.raise_for_status()
    return resposta.content


def _arquivo(z: zipfile.ZipFile, parte: str) -> str | None:
    """Nome do CSV do zip que contém `parte` (ex.: "DRE_con")."""
    for nome in z.namelist():
        if parte.lower() in nome.lower():
            return nome
    return None


def _ler(z: zipfile.ZipFile, parte: str, colunas: list[str] | None = None) -> pd.DataFrame | None:
    nome = _arquivo(z, parte)
    if nome is None:
        return None
    with z.open(nome) as f:
        df = pd.read_csv(
            f, sep=";", encoding="latin-1", dtype=str, usecols=lambda c: colunas is None or c in colunas
        )
    return df


# ---------------------------------------------------------------- DFP


def _contas(df: pd.DataFrame | None) -> pd.DataFrame:
    """Última versão de cada documento, com o ano do exercício e o valor em R$."""
    if df is None or df.empty:
        return pd.DataFrame(columns=["cnpj", "ano", "ordem", "conta", "descricao", "valor", "bruto", "nome"])
    df = df.copy()
    df["VERSAO"] = pd.to_numeric(df["VERSAO"], errors="coerce").fillna(0)
    df = df[df["VERSAO"] == df.groupby(["CNPJ_CIA", "DT_REFER"])["VERSAO"].transform("max")]
    escala = df["ESCALA_MOEDA"].fillna("").str.upper().map(lambda e: 1000.0 if e.startswith("MIL") else 1.0)
    return pd.DataFrame({
        "cnpj": df["CNPJ_CIA"].map(_cnpj),
        "ano": df["DT_FIM_EXERC"].str[:4].astype(int),
        "ordem": df["ORDEM_EXERC"].fillna("").str.upper().map(lambda o: 0 if o.startswith("PEN") else 1),
        "conta": df["CD_CONTA"].fillna(""),
        "descricao": df["DS_CONTA"].fillna("").str.lower(),
        "valor": pd.to_numeric(df["VL_CONTA"], errors="coerce") * escala,
        "bruto": pd.to_numeric(df["VL_CONTA"], errors="coerce"),  # o lucro por ação (3.99) não usa a escala
        "nome": df["DENOM_CIA"].fillna(""),
    })


def _lucro(grupo: pd.DataFrame) -> tuple[float | None, float | None]:
    """(lucro do período, lucro atribuído aos controladores) de uma DRE."""
    nivel2 = grupo[grupo["conta"].str.count(r"\.") == 1]
    linhas = nivel2[
        nivel2["descricao"].str.contains("lucro|prejuízo|prejuizo")
        & nivel2["descricao"].str.contains("período|periodo|exercício|exercicio")
    ]
    if linhas.empty:
        return None, None
    final = linhas.iloc[linhas["conta"].map(lambda c: int(c.split(".")[1]) if c.split(".")[1].isdigit() else 0).argmax()]
    filhos = grupo[
        grupo["conta"].str.startswith(final["conta"] + ".")
        & grupo["descricao"].str.contains("controlador")
        & ~grupo["descricao"].str.contains("não controlador|nao controlador|minorit")
    ]
    controladores = float(filhos.iloc[0]["valor"]) if not filhos.empty else None
    return float(final["valor"]), controladores


def _lpa(grupo: pd.DataFrame) -> float | None:
    """Lucro básico por ação (R$), da classe com maior valor absoluto."""
    linhas = grupo[grupo["conta"].str.startswith("3.99.01.") & grupo["bruto"].notna() & (grupo["bruto"] != 0)]
    if linhas.empty:
        return None
    return float(linhas.loc[linhas["bruto"].abs().idxmax(), "bruto"])


def _patrimonio(grupo: pd.DataFrame) -> float | None:
    """Patrimônio líquido (consolidado, com minoritários): 2.03 nas empresas, 2.0x nos bancos."""
    linhas = grupo[(grupo["conta"].str.count(r"\.") == 1) & grupo["descricao"].str.contains("patrim")]
    if linhas.empty:
        return None
    v = linhas.iloc[0]["valor"]
    return float(v) if pd.notna(v) else None


def _valor(grupo: pd.DataFrame, conta: str, contem: str | None = None) -> float | None:
    linha = grupo[grupo["conta"] == conta]
    if linha.empty:
        return None
    if contem and not re.search(contem, linha.iloc[0]["descricao"]):
        return None
    v = linha.iloc[0]["valor"]
    return float(v) if pd.notna(v) else None


def _por_empresa(df: pd.DataFrame) -> dict[tuple[str, int], pd.DataFrame]:
    """{(cnpj, ano): contas}, preferindo o exercício "ÚLTIMO" ao "PENÚLTIMO" do mesmo ano."""
    if df.empty:
        return {}
    df = df[df["ordem"] == df.groupby(["cnpj", "ano"])["ordem"].transform("max")]
    return {chave: g for chave, g in df.groupby(["cnpj", "ano"])}


def _acoes(z: zipfile.ZipFile) -> dict[tuple[str, int], float]:
    """Ações em circulação (total do capital − tesouraria) por (cnpj, ano)."""
    df = _ler(z, "composicao_capital")
    if df is None or df.empty:
        return {}
    col = {c.upper(): c for c in df.columns}
    total = next((col[c] for c in col if "TOTAL" in c and "CAP_INTEGR" in c), None)
    tesouro = next((col[c] for c in col if "TOTAL" in c and "TESOURO" in c), None)
    if total is None or "CNPJ_CIA" not in df or "DT_REFER" not in df:
        return {}
    if "VERSAO" in df:
        df["VERSAO"] = pd.to_numeric(df["VERSAO"], errors="coerce").fillna(0)
        df = df[df["VERSAO"] == df.groupby(["CNPJ_CIA", "DT_REFER"])["VERSAO"].transform("max")]
    resultado = {}
    for _, r in df.iterrows():
        qt = pd.to_numeric(r[total], errors="coerce")
        qt_tes = pd.to_numeric(r[tesouro], errors="coerce") if tesouro else 0
        if pd.isna(qt) or qt <= 0:
            continue
        resultado[(_cnpj(r["CNPJ_CIA"]), int(str(r["DT_REFER"])[:4]))] = float(qt - (0 if pd.isna(qt_tes) else qt_tes))
    return resultado


def processar_dfp(conteudo: bytes) -> dict[tuple[str, int], dict]:
    """{(cnpj, ano): {nome, receita, lucro, lucro_controladores, ativo_total, ativo_circulante,
    passivo_circulante, emprestimos_lp, patrimonio_liquido, acoes, financeira}}."""
    z = zipfile.ZipFile(io.BytesIO(conteudo))
    partes = {}
    for dem in ("DRE", "BPA", "BPP"):
        partes[dem] = {
            tipo: _por_empresa(_contas(_ler(z, f"{dem}_{tipo}", COLUNAS))) for tipo in ("con", "ind")
        }
    acoes = _acoes(z)

    chaves = set()
    for dem in partes.values():
        for tipo in dem.values():
            chaves |= set(tipo)

    def grupo(dem: str, chave) -> tuple[pd.DataFrame | None, str | None]:
        for tipo in ("con", "ind"):
            g = partes[dem][tipo].get(chave)
            if g is not None and g["valor"].notna().any() and (g["valor"].fillna(0) != 0).any():
                return g, tipo
        return None, None

    resultado = {}
    for chave in chaves:
        dre, tipo_dre = grupo("DRE", chave)
        bpa, _ = grupo("BPA", chave)
        bpp, _ = grupo("BPP", chave)
        dados: dict = {}
        nome = ""
        if dre is not None:
            nome = dre.iloc[0]["nome"]
            dados["receita"] = _valor(dre, "3.01")
            lucro, controladores = _lucro(dre)
            dados["lucro"] = lucro
            if controladores is None and tipo_dre == "ind":
                controladores = lucro
            if controladores is None:
                ind = partes["DRE"]["ind"].get(chave)
                controladores = _lucro(ind)[0] if ind is not None else None
            dados["lucro_controladores"] = controladores if controladores is not None else lucro
        if bpa is not None:
            nome = nome or bpa.iloc[0]["nome"]
            dados["ativo_total"] = _valor(bpa, "1")
            dados["ativo_circulante"] = _valor(bpa, "1.01", r"circulante")
        if bpp is not None:
            dados["passivo_circulante"] = _valor(bpp, "2.01", r"circulante")
            dados["emprestimos_lp"] = _valor(bpp, "2.02.01", r"empr[ée]stimo|financiamento|d[ée]bito")
            dados["patrimonio_liquido"] = _patrimonio(bpp)
            if dados.get("passivo_circulante") is not None and dados.get("emprestimos_lp") is None:
                dados["emprestimos_lp"] = 0.0
        dados["financeira"] = bpa is not None and dados.get("ativo_circulante") is None
        # Ações em circulação: a composição do capital e, para conferir, lucro ÷ lucro por ação.
        # Algumas empresas informam uma das duas em milhares; a escala certa é escolhida na
        # análise, com o preço da época (ver experiencias._acoes_corrigidas)
        lpa = _lpa(dre) if dre is not None else None
        if lpa and dados.get("lucro_controladores"):
            dados["acoes_lpa"] = abs(dados["lucro_controladores"] / lpa)
        if chave in acoes:
            dados["acoes"] = acoes[chave]
        if any(v is not None for k, v in dados.items() if k != "financeira"):
            resultado[chave] = {"nome": nome, **dados}
    return resultado


# ---------------------------------------------------------------- FCA (códigos de negociação)


def processar_fca(conteudo: bytes) -> dict[str, tuple[str, str]]:
    """{código de negociação: (cnpj, nome)}."""
    z = zipfile.ZipFile(io.BytesIO(conteudo))
    df = _ler(z, "valor_mobiliario")
    if df is None or df.empty:
        return {}
    col = {c.lower(): c for c in df.columns}
    c_cnpj = next((col[c] for c in col if "cnpj" in c), None)
    c_cod = next((col[c] for c in col if "codigo_negociacao" in c), None)
    c_nome = next((col[c] for c in col if "nome_empresarial" in c), None)
    if c_cnpj is None or c_cod is None:
        return {}
    resultado = {}
    for _, r in df.iterrows():
        codigo = str(r[c_cod] or "").strip().upper()
        if re.fullmatch(r"[A-Z0-9]{4}\d{1,2}", codigo):
            resultado[codigo] = (_cnpj(r[c_cnpj]), str(r[c_nome] or "") if c_nome else "")
    return resultado


# ---------------------------------------------------------------- atualização


def _precisa(db: Session, nome: str, ano: int) -> bool:
    return ano >= datetime.now().year - ANOS_REBAIXAR or db.get(CvmArquivo, nome) is None


def _marcar(db: Session, nome: str, linhas: int) -> None:
    registro = db.get(CvmArquivo, nome) or CvmArquivo(nome=nome)
    registro.linhas = linhas
    registro.updated_at = datetime.utcnow()
    db.merge(registro)


def atualizar(db: Session, status: dict | None = None) -> None:
    """Baixa e processa as DFPs e FCAs que faltam. `status` recebe o progresso ("etapa")."""
    ultimo = datetime.now().year
    anos = list(range(PRIMEIRO_ANO, ultimo + 1))
    for ano in anos:
        nome = f"fca_{ano}"
        if not _precisa(db, nome, ano):
            continue
        if status is not None:
            status["etapa"] = f"CVM: códigos de negociação de {ano}"
        conteudo = _baixar(URL_FCA.format(ano=ano))
        if conteudo is None:
            continue
        codigos = processar_fca(conteudo)
        for codigo, (cnpj, nome_empresa) in codigos.items():
            db.merge(CvmTicker(codigo=codigo, cnpj=cnpj, nome=nome_empresa))
        _marcar(db, nome, len(codigos))
        db.commit()

    for ano in anos:
        nome = f"dfp_{ano}"
        if not _precisa(db, nome, ano):
            continue
        if status is not None:
            status["etapa"] = f"CVM: demonstrativos de {ano}"
        conteudo = _baixar(URL_DFP.format(ano=ano))
        if conteudo is None:
            continue
        linhas = processar_dfp(conteudo)
        for (cnpj, ano_ref), dados in linhas.items():
            existente = db.get(CvmDemonstrativo, (cnpj, ano_ref))
            # O arquivo do próprio ano ("ÚLTIMO") vale mais que o do ano seguinte ("PENÚLTIMO"):
            # só completa campos que faltam quando o registro veio de outro arquivo
            if existente is not None and ano_ref != ano:
                antigos = json.loads(existente.dados_json or "{}")
                for k, v in dados.items():
                    if antigos.get(k) is None:
                        antigos[k] = v
                dados = antigos
            db.merge(CvmDemonstrativo(cnpj=cnpj, ano=ano_ref, nome=dados.pop("nome", None) or None,
                                      dados_json=json.dumps(dados)))
        _marcar(db, nome, len(linhas))
        db.commit()


def carregar(db: Session) -> tuple[dict[str, str], dict[str, dict[int, dict]], dict[str, str]]:
    """(código → cnpj, cnpj → {ano: dados}, cnpj → nome)."""
    codigos = {t.codigo: t.cnpj for t in db.query(CvmTicker).all()}
    demonstrativos: dict[str, dict[int, dict]] = {}
    nomes: dict[str, str] = {}
    for d in db.query(CvmDemonstrativo).all():
        demonstrativos.setdefault(d.cnpj, {})[d.ano] = json.loads(d.dados_json or "{}")
        if d.nome:
            nomes[d.cnpj] = d.nome
    return codigos, demonstrativos, nomes


def cnpj_do_ticker(ticker: str, codigos: dict[str, str]) -> str | None:
    """CNPJ pelo código exato ou, sem ele, por outro código da mesma empresa (4 letras)."""
    if ticker in codigos:
        return codigos[ticker]
    prefixo = ticker[:4]
    for codigo, cnpj in codigos.items():
        if codigo[:4] == prefixo:
            return cnpj
    return None
