# Projeto: B3 Dashboard (Analisador de Ações B3)

Repositório: https://github.com/Lucas-Savi/b3-dashboard

Aplicação web para análise fundamentalista de ações listadas na B3 (Bolsa de Valores do Brasil), com foco nos indicadores de Benjamin Graham.

Este repositório une dois projetos:
- **App principal** (`backend/` + `frontend/`): React + FastAPI, vindo do antigo repositório `analisador-acoes-b3`.
- **Dashboards legados** (`legacy/`): dois HTMLs estáticos que abrem com duplo clique (carteira pessoal e navegador de empresas da B3). Ver a seção "Dashboards legados" no fim deste arquivo. As funcionalidades deles serão portadas para o app principal aos poucos.

---

## Stack Tecnológica

### Frontend
- **React 18 + Vite** — SPA com build rápido
- **TypeScript** — tipagem estática em todo o frontend
- **Tailwind CSS** — estilização utilitária
- **shadcn/ui** — componentes de UI acessíveis e customizáveis
- **Recharts** — gráficos (histórico de preços, indicadores, comparativos)
- **React Query (TanStack Query)** — cache e gerenciamento de estado assíncrono

### Backend
- **Python 3.11+**
- **FastAPI** — API REST com documentação automática (Swagger em `/docs`)
- **SQLite + SQLAlchemy** — cache local de dados financeiros
- **pandas / numpy** — cálculos financeiros e manipulação de dados
- **APScheduler** — atualização periódica dos dados em cache

### Dados (open, sem login)
| Fonte | Uso | Endpoint/Lib |
|---|---|---|
| **brapi.dev** | Cotações, dados básicos de ações brasileiras | `https://brapi.dev/api/quote/{ticker}` |
| **yfinance** | Dados históricos, fundamentos (Yahoo Finance) | `pip install yfinance` — ticker com sufixo `.SA` |
| **CVM (dados.cvm.gov.br)** | Demonstrativos contábeis oficiais (ITR, DFP) | API REST aberta, sem autenticação |
| **fundamentus** | Scraping de indicadores fundamentalistas | `pip install fundamentus` |

---

## Funcionalidades do Produto

### 1. Busca e Listagem de Ativos
- Busca por ticker ou nome da empresa
- Listagem de todas as ações da B3 com filtros por setor
- Tabela resumo com indicadores principais ordenáveis

### 2. Página de Ativo
- Preço atual, variação diária, volume
- Gráfico de histórico de preços (1M, 3M, 6M, 1A, 5A)
- Painel completo de indicadores fundamentalistas
- Demonstrativos financeiros simplificados (Receita, Lucro, Dívida)

### 3. Análise de Benjamin Graham
Indicadores calculados e exibidos com semáforo (verde/amarelo/vermelho):

| Indicador | Critério Graham | Fórmula |
|---|---|---|
| **Número de Graham** | Preço atual < Número de Graham | `√(22.5 × LPA × VPA)` |
| **Margem de Segurança** | > 0% (quanto maior, melhor) | `(Graham - Preço) / Graham × 100` |
| **P/L** (Preço/Lucro) | ≤ 15 | `Preço / LPA` |
| **P/VPA** (Preço/Valor Patrimonial) | ≤ 1.5 | `Preço / VPA` |
| **P/L × P/VPA** | ≤ 22.5 | Produto dos dois acima |
| **Liquidez Corrente** | ≥ 2.0 | `Ativo Circulante / Passivo Circulante` |
| **Dívida/Patrimônio** | ≤ 1.0 | `Dívida Total / Patrimônio Líquido` |
| **Crescimento de Lucros** | Positivo nos últimos 10 anos | Tendência do LPA |

### 4. Screener (Filtro de Ações)
- Filtrar ações que atendam todos os critérios de Graham simultaneamente
- Filtros customizáveis por faixas de cada indicador
- Exportar lista em CSV

### 5. Comparação de Ativos
- Comparar até 4 ativos lado a lado nos indicadores fundamentalistas

### 6. Ranking de Dividendos (aba `/dividendos`)
- Usa o cache do screener (`GET /api/ranking/dividendos`)
- Nota 0–100 = média de: DY (DY 5A, ou DY 12M sem 5 anos; ≥ 12% = 100), recorrência (% dos últimos 10 anos completos com provento), estabilidade (100 × (1 − CV dos proventos anuais por ação)) e rentabilidade 5A (CAGR do preço; ≥ 15% a.a. = 100, queda = 0). Se o preço caiu em 5 anos, nota × 0,7
- Abre filtrado pelas aprovadas por Graham; filtros de P/L máximo, DY mínimo e recorrência mínima; botões "Ordenar por" combináveis (vários marcados = média das posições em cada critério; empate = melhor nota). Empate na nota: menor P/L
- Rentabilidade 5 anos: alta do preço em 5 anos `(atual / 5 anos atrás − 1) × 100` e média anual composta (CAGR); só valorização, sem proventos. Filtros de mínimo para as duas

### 7. O Investidor Inteligente (aba `/investidor-inteligente`)
- Seleção pelos critérios do livro de Graham (ed. 1973), sobre o cache do screener (`GET /api/investidor-inteligente/?perfil=`)
- **Defensivo** (cap. 14): receita ≥ R$ 4 bi (ajustável; utilities: ativos ≥ metade), liquidez ≥ 2 e dívida LP ≤ capital de giro (utilities: dívida LP ≤ 2× PL; bancos: não se aplica), lucro positivo em todos os anos, dividendos há 20 anos seguidos, crescimento do LPA ≥ 2,92% a.a. (= +1/3 em 10 anos, médias suavizadas), P/L sobre LPA médio de 3 anos ≤ 15, P/VPA ≤ 1,5 ou P/L × P/VPA ≤ 22,5
- **Empreendedor** (cap. 15): liquidez ≥ 1,5 e dívida LP ≤ 110% do capital de giro, sem prejuízo em 5 anos, paga dividendo, LPA atual > LPA do início, preço < 120% do VPA tangível
- **Net-nets**: preço ≤ 2/3 do NCAV por ação ((ativo circulante − passivo total) / ações)
- Balanço e DRE anuais do Yahoo (só 4–5 anos), convertidos para R$ quando a empresa reporta em outra moeda. Sem dado = não atende; não se aplica = fora da conta

### 8. Correlação de setores (aba `/correlacao`, menu "Setores")
- Histórico diário ajustado do Yahoo (desde 2000) das ações de cada setor em `backend/app/services/setores.py` + Ibovespa, cacheado na tabela `historico_preco` (`POST /api/correlacao/refresh`)
- Índice do setor = média simples dos retornos diários das ações com cotação no dia; trechos de preço parado (ticker antigo repetido) e saltos > +100% / < −80% ficam de fora
- Por setor base (`GET /api/correlacao/?base=&frequencia=diaria|semanal|mensal&anos=`): correlação, beta (efeito em % para cada 1% do base), média quando o base sobe/cai, % mesma direção, correlação sem o efeito do Ibovespa (resíduos) e defasada (período seguinte)
- Matriz de todos os setores (`/matriz`) e detalhe do par (`/par`: correlação móvel + dispersão)

### 9. Retorno real (aba `/retorno-real`)
- Usa o cache do screener (`GET /api/ranking/retorno-real?anos=10`): retornos por ano-calendário completo guardados em `screener_entry.retornos_json` (fechamentos mensais só ajustados por desdobramentos + proventos do Yahoo)
- Por ano: valorização = fechamento do ano / do ano anterior − 1; dividendos = proventos do ano / fechamento do ano anterior; total = soma; real = (1 + total) / (1 + IPCA) − 1
- No período (últimos N anos completos): médias anuais compostas, proventos reinvestidos no fim de cada ano; "dividendos a.a." = total a.a. − valorização a.a.; real a.a. = (1 + total a.a.) / (1 + IPCA a.a.) − 1 (Fisher, divide em vez de subtrair)
- IPCA anual: SGS 433 do Banco Central (mensal, acumulado nos 12 meses), cache de 24 h na tabela `inflacao_cache`; sem o BC, tabela fixa do IBGE em `services/inflacao.py` (atualizar a cada janeiro)
- Ordena pelo retorno real a.a.; filtros de período (5/10/15/20 anos), só período inteiro, Graham, real mínimo e dividendos mínimos

### 10. Setores × governos (aba `/governos`)
- Usa os índices setoriais da aba Setores (`historico_preco`, com proventos) e o IPCA mensal (SGS 433, cache `inflacao_cache` com `indice = "ipca_mensal"`; sem o BC, a tabela anual repartida por mês). `GET /api/governos/?medida=real|vs_ibov&lados=temer:fora`
- Mandatos em `services/governos.py` (`GOVERNOS`): FHC 2, Lula 1 e 2, Dilma 1, Dilma 2 (até 11/05/2016), Temer, Bolsonaro, Lula 3. Padrão: PT = esquerda; FHC, Temer e Bolsonaro = direita. A tela troca a classificação (esquerda, direita ou fora)
- Por mandato: retorno real a.a. (ou contra o Ibovespa); setor só entra com cotação em ≥ metade do mandato
- Esquerda × direita: retorno encadeado de cada lado, diferença das médias por mandato, correlação com "direita = 1" e p-valor por permutação exata dos rótulos entre mandatos (< 0,10 = "melhor na direita/esquerda")
- Antifrágil: positivo em todos os mandatos (mín. 5) e sem relação clara com o lado. Ordena pelo pior mandato

### 11. Carteira recomendada (aba `/carteira`, menu "Carteira")
- Usa o cache do screener (`retornos_json`, DY, recorrência, estabilidade). Período 5/10/15/20 anos completos ou "Máximo" (`anos=30`, todo o histórico) e valor a investir (opcional, para a renda em R$)
- O Yahoo tem cotações da B3 desde 2000, mas proventos só a partir de 2005–2010: os anos de cada ação antes do primeiro provento registrado ficam fora das contas (aparecem em cinza no ano a ano)
- Comportamento por ação: R$ 100 investidos (linha por ação + carteira, escala log) e mapa de calor do retorno total de cada ano
- Projeção (`horizonte` = 5/10/20/30 anos): lognormal com μ = ln(1 + retorno a.a. da carteira) e σ = desvio de ln(1 + retorno do ano); faixa nos percentis 10% e 90% (z = ±1,2816 × σ√k); dividendos do ano = patrimônio no início do ano × DY esperado
- Rendimento real esperado: IPCA esperado = mediana do Focus do Banco Central para cada ano (API Olinda `ExpectativasMercadoAnuais`, cache de 24 h em `inflacao_cache` com `indice = "ipca_focus"`; depois do último ano do Focus repete o último; sem o BC, `FOCUS_PADRAO` em `services/inflacao.py`, de 21/12/2026, atualizar de vez em quando). Real a.a. = (1 + rentabilidade esperada) / (1 + IPCA esperado médio no horizonte) − 1; valores "em reais de hoje" dividem pelo IPCA esperado acumulado até o ano. A tela tem botão Nominal / Em reais de hoje e campo para testar uma inflação fixa (`inflacao=`)
- Monte Carlo (`services/monte_carlo.py`, campo `monte_carlo` da resposta): 20.000 simulações por bootstrap histórico em blocos (trechos de anos reais seguidos da carteira, 3 anos em média, bootstrap estacionário), com incerteza da média (cada simulação desloca seus anos em log por t de Student × desvio/√n), no horizonte da projeção; valores reais pelo IPCA esperado. Percentis 5/25/50/75/95 por ano, 40 caminhos de exemplo, histograma do resultado final (até o p95; a última barra junta os 5% melhores), probabilidades (perder em termos reais e nominais, dobrar em termos reais, queda ≥ 30% do pico), queda máxima típica e dividendos do último ano. Semente fixa (`semente=`, botão "Sortear de novo"). Teste no passado (`teste_passado`): para cada janela de 5 anos seguidos (3 com pouca história), simula com os outros anos e conta quantas vezes o real caiu na faixa de 90% e de 50%, contra o modelo antigo (anos soltos). Em 43 ações com 30 anos: 86% na faixa de 90% (antigo 82%)
- **Escolher ações** (`POST /api/carteira/analisar`): a tela pede o valor investido (R$) em cada ação, R$ 10.000 ao adicionar; envia o valor como peso e o total como `valor`. A API também aceita pesos em % (em branco = divide o que falta para 100%). Carteira rebalanceada todo ano; ação sem cotação num ano tem o peso dividido entre as outras. Lista salva em `localStorage` (`b3_carteira_valores`; a antiga `b3_carteira_itens`, em %, vira R$ 10.000 por ação)
- Mostra: rentabilidade esperada = média anual composta do retorno total da carteira no período (e real, Fisher); dividendos esperados = Σ peso × DY base (DY 5A, ou 12M); risco = desvio padrão dos retornos anuais, faixa média ± 1 desvio, pior ano, correlação média; previsibilidade = 100 × (1 − CV dos dividendos anuais da carteira)
- **Aportes mensais** (`POST /api/carteira/aportes`, `services/aportes.py`): usa as ações e valores de "Escolher ações"; aporte mensal em R$ (salvo em `localStorage` `b3_carteira_aporte`) e % do aporte por ação (em branco = divide o que falta para 100%). Simulação mês a mês por ação, retorno do ano repartido em 12 meses, aporte no fim do mês, sem rebalancear; aporte corrigido a cada ano pelo IPCA esperado (opcional). Cenário base = CAGR de cada ação; Monte Carlo com 20.000 sorteios pelo mesmo método (blocos + incerteza da média; o mesmo ano para todas as ações; ano sem dado de uma ação = média das outras). Mostra investido × patrimônio, dividendos/mês (DY esperado), chance de terminar abaixo do investido e composição final por ação. Botão "Melhor distribuição" (`POST /api/carteira/aportes/otimizar`, `aportes.otimizar_pesos`): preenche o % de cada ação que maximiza o patrimônio final mediano do Monte Carlo (mesmos sorteios, semente e horizonte), teto de 40% do aporte por ação (ou 100/n se houver menos de 3), passos de 5% (busca gulosa + troca de 5% entre pares); como não há rebalanceamento, o final é linear nos % (A + B·w), então simula só uma vez. Mostra a mediana e a chance de terminar abaixo do investido antes e depois
- **Montar carteira** (`GET /api/carteira/montar?estrategia=rentabilidade|risco|recorrencia`): candidatas pagaram nos últimos 12 meses, recorrência ≥ 80%, DY ≥ 4%, ≥ 5 anos de cotação (ajustáveis). Uma classe por empresa (4 letras), máx. 2 por setor (setores da aba Setores, senão do Yahoo), pesos iguais. Rentabilidade = maior retorno a.a.; risco = guloso que adiciona a ação que menos aumenta a volatilidade; recorrência = maior média de recorrência e estabilidade (empate: maior DY)

### 12. Monte Carlo de todas as ações (aba `/monte-carlo`, menu "Monte Carlo")
- `GET /api/monte-carlo/ranking?anos=30&horizonte=10&inflacao=&semente=` (`services/monte_carlo_ranking.py`): simula cada ação do cache do screener sozinha com o método da Carteira (`monte_carlo.caminhos`: blocos + incerteza da média), 10.000 futuros por ação, semente própria por ação (semente + ticker). Anos antes do primeiro provento ficam fora; ação com < 5 anos não entra. Resultado guardado em memória até o cache do screener mudar
- Por ação, em reais de hoje (IPCA esperado do Focus ou fixo): mediana real a.a., cenário ruim (p5) e bom (p95) a.a., p25/p75, chance de ganhar da inflação, de dobrar (real), de perder nominal, de queda ≥ 30% do pico e queda máxima mediana
- Ranking na tela: botões "Ordenar por" combináveis (média das posições); padrão = mediana real a.a. + cenário ruim. Filtros: mínimo de anos de história (padrão 15), chance mínima de ganhar da inflação, DY mínimo, só Graham. Clicar na linha abre o leque de futuros da ação (`POST /api/carteira/analisar` com ela sozinha, 20.000 futuros e teste no passado)

### 13. Swing trade (aba `/swing-trade`, menu "Swing Trade")
- Cotações diárias ajustadas + volume do Yahoo (5 anos) de todas as ações do screener + Ibovespa, tabela `historico_diario` (`POST /api/swing-trade/refresh`, botão "Atualizar cotações")
- `GET /api/swing-trade/ranking?horizonte=21&anos=2&vol=recente|historica&alvo=5&stop=5&semente=&data_base=` (`services/swing_trade.py`): Monte Carlo de cada ação sozinha, 10.000 futuros de `horizonte` pregões (21 ≈ 1 mês). Bootstrap em blocos de dias seguidos (média 5 pregões) dos retornos em log dos últimos `anos`; com `vol=recente` (padrão) cada dia é dividido pela volatilidade da época (EWMA λ = 0,94) e multiplicado pela de hoje (filtered historical simulation); incerteza da média (t de Student × erro padrão). Retornos diários > +100% / < −80% saem
- Por ação: percentis 5/10/25/50/75/90/95 do retorno no fim, chance de alta, de fechar acima do alvo / abaixo do stop, de tocar o alvo / stop (fechamento de algum dia) e alvo antes do stop; volume médio R$ (21 pregões), retorno 1M/3M, volatilidade. `data_base` simula como se fosse uma data passada
- Tela: filtros de volume mínimo (padrão R$ 1 mi/dia), chance de alta, mediana, Graham; "Ordenar por" combinável (padrão mediana + cenário ruim). Linha abre o leque dia a dia (`GET /acao/{ticker}`, com o que aconteceu se a data base for passada)
- **Baixar simulação** (CSV `;` e vírgula decimal, `lib/swingCsv.ts`) e, no mês seguinte, **Enviar CSV** (`POST /api/swing-trade/avaliar`): baixa as cotações de agora e mostra % na faixa de 90% e 50%, onde caiu cada resultado (percentil), acerto da direção, Brier da chance de alta, calibração, toque do alvo, N primeiras do arquivo × média × Ibovespa, correlação de Spearman mediana prevista × real. Período incompleto = parcial até o último pregão
- **Valor do trade** (`valor=`, salvo em `localStorage` `b3_swing_valor`, padrão R$ 20.000; `outras_vendas=`, `custo_pct=` padrão 0,03% por ordem, `corretagem=` R$/ordem): em cada futuro, lucro = venda − compra − custos; IR de 15% (operação comum, pessoa física) sobre o lucro, isento se vendas de ações no mês (esta + `outras_vendas`) ≤ R$ 20.000 (`ALIQUOTA_IR`, `LIMITE_ISENCAO` em `swing_trade.py`; regra da Receita, mantida em 2026 depois que a MP 1.303/2025 caducou). Mostra líquido mediano, imposto mediano e médio, faixa de 90% do líquido, chance de pagar IR e de lucro líquido. Vai no CSV e a avaliação calcula o líquido real de cada ação (cada trade sozinho no mês)
- **Teste no passado** (`GET /api/swing-trade/teste-passado?meses=12&volume_minimo=`): os mesmos números para cada um dos últimos 12 períodos, simulando só com os dados até a data (1.000 futuros por ação)

### 14. Experiências de Graham (aba `/experiencias`, menu "Experiências")
- Os 8 critérios de escolha de "O Investidor Inteligente" (Graham comprou 30 ações de cada em 30/06/1968 e reavaliou em 30/06/1971), repetidos em todo fim de junho com dados (`GET /api/experiencias/?n=30&prazo=3&volume_minimo=1000000`, `services/experiencias.py`)
- Dados (`POST /api/experiencias/refresh`): histórico mensal do Yahoo desde 2000 (fechamento só com desdobramentos, ajustado, máximo do mês, volume R$, proventos, desdobramentos) na tabela `historico_mensal`; DFPs e FCAs da CVM desde 2010 (`services/cvm.py`, o arquivo de 2010 traz 2009) em `cvm_demonstrativo` / `cvm_ticker` / `cvm_arquivo` (anos fechados não são baixados de novo, menos os 2 últimos). A carteira de junho usa a DFP do ano anterior
- Universo do ano: volume médio ≥ `volume_minimo` nos 3 meses, uma classe por empresa (4 letras, a mais negociada; units usam o preço da ON/PN nos critérios da CVM). Carteira = n ações (ou 1/3 do universo, se menor; < 5 = ano fora), pesos iguais, retorno total. Critério sem n ações válidas no ano fica fora do ano (posição financeira forte aceita ≥ 5)
- Critérios: 1 menor P/L (valor de mercado com o preço da época ÷ lucro dos controladores); 2 maior DY 12M, até 15% (`DY_MAXIMO`) e só de quem pagou em pelo menos 4 dos últimos 5 anos (com menos história, todos menos um, mín. 3); 3 mais anos seguidos com provento (empate: volume); 4 mais ações em circulação (como no livro); 5 maior liquidez corrente com PL > 0 e empréstimos LP ≤ capital de giro (sem bancos); 6 menor preço nominal da época (desfaz desdobramentos posteriores); 7 menor preço ÷ máximo anterior (≥ 3 anos de cotação); 8 qualidade = média dos percentis de % de anos com lucro, crescimento do LPA, % de anos com provento e crescimento dos proventos (10 anos, mín. 5 de DFP)
- Ações em circulação: composição do capital da DFP; algumas empresas informam em milhares, então `_acoes_corrigidas` escolhe entre ×1, ×1.000 e ÷1.000 a que dá P/VPA mais perto de 1
- Por critério: média anual composta remontando todo junho, real (IPCA mensal), mercado (todas do universo, peso igual) e Ibovespa nos mesmos anos, % de anos acima, percentil contra 2.000 estratégias sorteadas, experiências de `prazo` anos (média anual vs mercado). Período máximo de cada critério ou o mesmo para todos (`resumo_comum`). Carteira de hoje de cada critério. Viés de sobrevivência: só ações listadas hoje

---

## Estrutura de Pastas

```
b3-dashboard/
├── frontend/                  # React + Vite
│   ├── src/
│   │   ├── components/        # Componentes reutilizáveis
│   │   ├── pages/             # Páginas (Home, Ativo, Screener, Comparar)
│   │   ├── hooks/             # React Query hooks para cada endpoint
│   │   ├── lib/               # Utilitários, formatadores (BRL, %)
│   │   └── types/             # Tipos TypeScript compartilhados
│   ├── package.json
│   └── vite.config.ts
│
├── backend/                   # Python + FastAPI
│   ├── app/
│   │   ├── main.py            # Entry point FastAPI
│   │   ├── routers/           # Endpoints por domínio (quote, fundamentals, graham)
│   │   ├── services/          # Lógica de negócio e cálculos
│   │   │   ├── graham.py      # Cálculos de Benjamin Graham
│   │   │   ├── brapi.py       # Integração brapi.dev
│   │   │   ├── cvm.py         # Integração CVM
│   │   │   └── yfinance_service.py
│   │   ├── models/            # SQLAlchemy models
│   │   ├── schemas/           # Pydantic schemas
│   │   └── database.py        # Configuração SQLite
│   ├── requirements.txt
│   └── .env.example
│
├── legacy/                    # Dashboards HTML estáticos (index.html, b3-empresas.html)
├── start.bat / start.ps1      # Sobe backend + frontend no Windows
└── CLAUDE.md
```

---

## Comandos de Desenvolvimento

```bash
# Backend
cd backend
python -m venv venv
venv\Scripts\activate          # Windows
pip install -r requirements.txt
uvicorn app.main:app --reload  # http://localhost:8000
# Docs: http://localhost:8000/docs

# Frontend
cd frontend
npm install
npm run dev                    # http://localhost:5173
```

---

## Workflow Git / GitHub

O repositório é mantido no GitHub e deve ser atualizado a cada funcionalidade concluída.

### Regras de commit e push
- **Commit + push após cada funcionalidade concluída** — não commitar código incompleto ou quebrado
- Mensagens de commit em **português**, no imperativo: `"Adiciona cálculo do Número de Graham"`
- Prefixos obrigatórios nas mensagens:
  - `feat:` — nova funcionalidade
  - `fix:` — correção de bug
  - `refactor:` — refatoração sem mudança de comportamento
  - `docs:` — apenas documentação
  - `chore:` — configuração, dependências, CI

### Arquivos que NUNCA devem ir ao GitHub
O `.gitignore` deve sempre excluir:
- `backend/venv/` e `frontend/node_modules/`
- `*.db` e `*.sqlite` — banco de dados local de cache
- `.env` — variáveis de ambiente (usar `.env.example` como template)
- `__pycache__/` e `*.pyc`
- `dist/` e `.vite/`

### Fluxo de trabalho
```bash
# Verificar estado antes de commitar
git status
git diff

# Criar commit com mensagem descritiva
git add <arquivos-especificos>
git commit -m "feat: adiciona screener com filtros de Graham"

# Push para o GitHub
git push origin master
```

### Branch strategy
- `master` — branch principal, sempre estável e funcionando
- Para mudanças experimentais ou grandes refatorações, criar branch separada:
  `git checkout -b feat/nome-da-feature`

---

## Regras e Convenções

- **Sem login obrigatório** — toda fonte de dados deve ser de acesso público e gratuito
- **Cache obrigatório** — dados de fundamentos são cacheados no SQLite por 24h; cotações por 15min
- **Sem chaves de API pagas** — usar apenas tiers gratuitos e abertos
- **TypeScript strict** no frontend — sem `any` explícito
- **Pydantic v2** para validação de dados no backend
- Formatação monetária sempre em **BRL (R$)**
- Percentuais com **2 casas decimais**
- Números de Graham exibidos com **2 casas decimais**

---

## Contexto de Domínio: Benjamin Graham

Benjamin Graham (pai do value investing) estabeleceu critérios para identificar ações subvalorizadas com margem de segurança. No contexto brasileiro:

- **LPA** = Lucro Por Ação (equivalente ao EPS americano)
- **VPA** = Valor Patrimonial Por Ação (Book Value per share)
- **P/L** = equivalente ao P/E ratio
- **P/VPA** = equivalente ao P/B ratio
- Ações de bancos e financeiras têm métricas diferentes (Liquidez Corrente não se aplica da mesma forma)
- Preferir ações do **Ibovespa** e **IBrX-100** para dados mais confiáveis nas APIs abertas

---

## Dashboards legados (`legacy/`)

Dois arquivos HTML independentes, sem build, sem dependências e sem servidor. Basta abrir no navegador.

| Arquivo | Função |
|---|---|
| `legacy/index.html` | Carteira pessoal com 3 ações fixas (TAEE11, SANB11, ENGI11) e preços editáveis salvos em `localStorage` |
| `legacy/b3-empresas.html` | Lista todas as ações/FIIs/BDRs da B3, aplica a fórmula de Graham e mostra dados financeiros detalhados por empresa |

### legacy/index.html — Personal Dashboard

#### Architecture

Single file with CSS in `<style>`, HTML structure, and JavaScript in `<script>`.

#### Data flow

1. On load, `load()` reads `localStorage` (`b3_stocks_data`). If empty, falls back to the hardcoded `DEFAULT` array at the top of the script.
2. `render()` calls `renderCards(stocks)` and `renderTable(stocks)` — both read from the same `stocks` array in memory.
3. Derived values (change R$, change %) are computed on the fly by `change(s)` and `changePct(s)` — never stored, only displayed.

#### Edit mode

Toggled by the **Editar / Salvar** button. When active, `body.editing` class is added, which via CSS makes all `.val` spans `contenteditable`. On save, the script walks every `.card[data-idx]`, reads `.val[data-field]` spans, strips BRL formatting, parses floats, and writes back into `stocks[idx][field]`. Then `save(stocks)` persists to `localStorage` and `render()` re-renders everything.

#### Adding a new stock

Add an entry to the `DEFAULT` array (fields: `symbol`, `name`, `color`, `price`, `open`, `high`, `low`, `prevClose`, `volume`). `renderCards` and `renderTable` are data-driven and will pick it up automatically.

#### localStorage keys (index.html)

| Key | Contents |
|---|---|
| `b3_stocks_data` | JSON array of stock objects |
| `b3_stocks_date` | Human-readable string of last save timestamp |

To reset to defaults, clear these two keys in DevTools → Application → Local Storage.

---

### legacy/b3-empresas.html — B3 Company Browser & Graham Analysis

#### API: brapi.dev (free, no authentication required)

Base URL: `https://brapi.dev/api`

All endpoints work without a token. A free token from brapi.dev removes rate limiting and is recommended for the Graham bulk fetch.

##### Endpoints used

| Endpoint | Purpose |
|---|---|
| `GET /quote/list?limit=1000&type={stock\|fund\|bdr}` | Lists all B3 companies (`stock`, `name`, `close`, `change`, `market_cap`, `sector`, `logo`) |
| `GET /quote/{tickers}?fundamental=true` | **Bulk Graham fetch** — batches of 20, returns `earningsPerShare` + `priceEarnings`. Uses the lighter endpoint to avoid rate limiting |
| `GET /quote/{ticker}?range={range}&interval=1d&modules=defaultKeyStatistics,summaryProfile,financialData` | **Modal only** — full detail with price history, VPA (`bookValue`), P/VP, ROE, sector, description |

> **Why two different endpoints?** The `modules=` endpoint is heavily rate-limited on the free tier. Requesting it for 500+ stocks in batches triggers HTTP 429 after the first few calls. The `fundamental=true` endpoint is much more permissive and reliably returns LPA and P/L for every stock. Module data is fetched on-demand per stock when the user opens a modal.

##### Fields returned per module

**Root level** (always present):
`symbol`, `regularMarketPrice`, `earningsPerShare` (LPA), `priceEarnings` (P/L), `marketCap`, `logourl`, `regularMarketChangePercent`, `fiftyTwoWeekHigh/Low`, `historicalDataPrice[]`

**`defaultKeyStatistics`**:
`bookValue` (VPA), `priceToBook` (P/VP), `returnOnEquity` (ROE), `beta`, `dividendYield`, `debtToEquity`, `currentRatio`, `pegRatio`, `enterpriseToEbitda`, `trailingEps`, `enterpriseValue`

**`summaryProfile`**:
`sector`, `industry`, `longBusinessSummary`, `website`, `cnpj`, `fullTimeEmployees`

**`financialData`**:
`profitMargins`, `returnOnAssets`, `ebitda`, `totalDebt`, `freeCashflow`, `revenueGrowth`, `grossMargins`

#### Graham formula

Two formulas, selected automatically by `calcG()`:

**Revised** (preferred — used in table after modal opens for that stock):
```
V* = sqrt(22.5 × LPA × VPA)
```
Requires `VPA = bookValue` from `defaultKeyStatistics` (only available after modal fetch).

**Original** (fallback — used in table for all stocks from bulk load):
```
V* = LPA × (8.5 + 2g) × (4.4 / Y)
```
- `g` = expected annual growth rate (user setting, default 5%)
- `Y` = Selic / risk-free rate (user setting, default 10.5%)
- Only requires `earningsPerShare` — always available from `fundamental=true`

Both: Margin of Safety = (V* − Price) / V* × 100

**5 Graham criteria evaluated per stock:**
1. LPA > 0 (profitable)
2. P/L ≤ 15
3. P/VP ≤ 1.5
4. P/L × P/VP ≤ 22.5 (combined Graham rule)
5. Margin of Safety ≥ 20%

#### Data loading strategy

- Company list cached 30 min per type (`b3_list_{type}`)
- Fundamental data cached 8 h per ticker (`b3_fund_{ticker}`) — merged on each fetch so modal data enriches bulk data
- Graham bulk fetch: batches of **20** tickers with **600 ms** delay using `fundamental=true`
- Modal fetch: single ticker with `modules=` — merged into `gData` so Graham table upgrades to revised formula after open
- HTTP 429: automatic retry up to 2× with exponential backoff (4 s, 8 s)
- Partial table results rendered after each successful batch

#### localStorage keys (b3-empresas.html)

| Key | Contents |
|---|---|
| `b3_list_{type}` | Cached company list for `stock`, `fund`, or `bdr` (30 min) |
| `b3_fund_{ticker}` | Cached fundamental data per ticker (8 h) |
| `b3_det_{ticker}_{range}` | Cached modal detail per ticker + time range (30 min) |
| `b3cfg` | User config JSON: `{ token }` — optional brapi.dev token |

---

### Sync automático (máquina local do Lucas)

Changes are committed and pushed automatically via a PostToolUse hook — no manual `git push` needed. The commit message includes the date/time of the change (`Auto-update: YYYY-MM-DD HH:mm`). The sync script lives at `C:\Users\lucas\.claude\sync-b3-dashboard.ps1`.
