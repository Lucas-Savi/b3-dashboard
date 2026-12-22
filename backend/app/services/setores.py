"""
Setores da B3 usados na aba "Correlação de setores".

Classificação própria, baseada nos subsetores da B3, com as ações mais negociadas de cada um
(uma classe por empresa, para não contar a mesma empresa duas vezes), com os tickers atuais:
AXIA3 = antiga Eletrobras, EMBJ3 = Embraer, JBSS32 = JBS, MBRF3 = Marfrig + BRF. O Yahoo guarda
o histórico antigo nos tickers novos. Empresas que fecharam o capital ou estão sem cotação no
Yahoo (Sul América, Cielo, Neoenergia, Carrefour Brasil, Gol, Azul...) ficam de fora, e ações sem
dado são ignoradas ao montar o índice do setor.
"""

SETORES: dict[str, list[str]] = {
    "Energia elétrica": [
        "EGIE3", "AXIA3", "TAEE11", "CMIG4", "CPLE3", "EQTL3", "ENGI11", "CPFE3",
        "ENEV3", "AURE3", "ALUP11", "ISAE4", "LIGT3", "COCE5",
    ],
    "Saneamento": ["SBSP3", "SAPR11", "CSMG3"],
    "Bancos": [
        "ITUB4", "BBDC4", "BBAS3", "SANB11", "BPAC11", "ITSA4", "BRSR6", "ABCB4",
        "BMGB4", "BRBI11", "BEES3", "BAZA3", "PINE4",
    ],
    "Seguros": ["BBSE3", "CXSE3", "PSSA3", "IRBR3", "WIZC3"],
    "Serviços financeiros": ["B3SA3", "CASH3"],
    "Petróleo e gás": ["PETR4", "PRIO3", "RECV3", "BRAV3", "UGPA3", "VBBR3", "CSAN3", "RAIZ4"],
    "Mineração": ["VALE3", "CMIN3", "BRAP4"],
    "Siderurgia e metalurgia": ["GGBR4", "GOAU4", "CSNA3", "USIM5", "FESA4"],
    "Papel e celulose": ["SUZB3", "KLBN11", "RANI3", "DXCO3"],
    "Químicos": ["BRKM5", "UNIP6"],
    "Construção civil": [
        "CYRE3", "MRVE3", "EZTC3", "DIRR3", "TEND3", "EVEN3", "JHSF3", "CURY3", "PLPL3",
        "MDNE3", "LAVV3", "TRIS3", "GFSA3",
    ],
    "Shoppings e imóveis": ["MULT3", "ALOS3", "IGTI11", "LOGG3", "SYNE3"],
    "Varejo": [
        "LREN3", "MGLU3", "AMER3", "BHIA3", "AZZA3", "CEAB3", "AUAU3",
        "VIVA3", "SBFG3", "LJQQ3", "ALPA4", "GRND3",
    ],
    "Supermercados": ["ASAI3", "PCAR3", "GMAT3"],
    "Carnes e frigoríficos": ["JBSS32", "MBRF3", "BEEF3"],
    "Alimentos e bebidas": ["ABEV3", "MDIA3", "CAML3", "SMTO3", "JALL3"],
    "Agronegócio": ["SLCE3", "AGRO3", "SOJA3", "TTEN3", "VITT3"],
    "Saúde": ["HAPV3", "RDOR3", "FLRY3", "QUAL3", "MATD3", "DASA3", "AALR3"],
    "Farmácias e farmacêuticas": ["RADL3", "PNVL3", "HYPE3", "BLAU3"],
    "Educação": ["COGN3", "YDUQ3", "ANIM3", "SEER3", "CSED3"],
    "Telecomunicações": ["VIVT3", "TIMS3", "DESK3", "FIQE3"],
    "Tecnologia": ["TOTS3", "LWSA3", "INTB3", "POSI3"],
    "Concessões e logística": ["MOTV3", "ECOR3", "RAIL3", "HBSA3", "SIMH3", "JSLG3", "TGMA3"],
    "Aluguel de carros": ["RENT3", "MOVI3", "VAMO3"],
    "Bens industriais": [
        "WEGE3", "EMBJ3", "POMO4", "RAPT4", "TUPY3", "LEVE3", "MYPK3", "ROMI3", "KEPL3", "SHUL4", "FRAS3",
    ],
}

# Ibovespa, usado para medir a correlação "sem o efeito do mercado"
IBOVESPA_YAHOO = "^BVSP"


def todos_os_tickers() -> list[str]:
    vistos: list[str] = []
    for tickers in SETORES.values():
        for t in tickers:
            if t not in vistos:
                vistos.append(t)
    return vistos
