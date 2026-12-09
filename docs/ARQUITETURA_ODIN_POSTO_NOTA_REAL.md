# 🏛️ ARQUITETURA ODIN: REPOSITÓRIO INDEPENDENTE POSTO NOTA REAL PE

> **Especificação Técnica, Gate de Arquitetura e Fluxograma Draw.io do Repositório**  
> **Diagrama Draw.io Importável:** [`docs/posto-nota-real-architecture.drawio`](./posto-nota-real-architecture.drawio)

---

## 📌 1. Visão Geral (O Que Vai Fazer)
O **Posto Nota Real PE** é uma aplicação web autônoma e independente para **auditoria e pontuação imparcial (0.0 a 10.0) de postos de combustíveis em Pernambuco**, cruzando bases oficiais de fiscalização (**ANP**, **IPEM-PE/INMETRO** e **SEFAZ-PE**) com dados geolocalizados e análise NLP de resenhas do **Google Maps**. Este repositório é isolado da estrutura `agents-autonomo` e contém toda a infraestrutura necessária para execução local, deploy no Render.com e evolução Serverless na AWS (Trilha 2 `CLF-C02`).

---

## 🔄 2. Como Vai Fazer (Fluxo Técnico Ponta a Ponta)

1. **Camada de Ingestão & Scoring (ETL Python — `data/`):**
   - `anp_ingestion.py`: carrega e filtra postos autorizados e histórico de autuações/interdições por município (`seed_dataset.json`).
   - `gmaps_scraper.py`: cruza locais do Google Maps com a base ANP usando distância geográfica **Haversine (< 100m)** e aplica análise **NLP por palavras-chave** (*metanol, bomba baixa, batizada, água no tanque*) para classificar sentimento (`POSITIVO`, `ATENCAO_ALERTAS`, `CRITICO_NEGATIVO`).
   - `score_calculator.py`: calcula deterministicamente a nota `0.0–10.0` em 4 pilares (Regularidade ANP `3.0`, Qualidade/Autuações ANP `3.0`, Metrologia IPEM `2.0`, Google & NLP `2.0`) e classifica o posto (`CONFIAVEL_EXCELENTE`, `REGULAR_ATENCAO`, `RISCO_INTERDITADO`).
2. **Camada de API, Multi-Mirror Overpass & Snapshot (`server/`):**
   - `server/server.py` (Backend HTTP principal no Render e local, porta `8090` / `PORT`) expõe `/api/health`, `/api/stats`, `/api/postos` (com busca automática por município + cache TTL `900s`), `/api/postos/nearby` e `/api/postos/:id`, com CORS habilitado para o frontend Angular separado.
   - **Resiliência Geoespacial (`Overpass nwr` + Fallback Local):** consulta múltiplos espelhos Overpass (`overpass-api.de`, `overpass.kumi.systems`, `maps.mail.ru`) com suporte a `node`/`way`/`relation`, enriquece com `seed_dataset.json` + **Data da Última Fiscalização (`ANP` / `IPEM-PE`)**, e mantém *snapshot* local (`data/osm_pe_snapshot.json`) para evitar falha por `502 Bad Gateway` / timeout.
3. **Camada Visual Separada — Frontend Angular (`frontend/`):**
   - **Projeto Angular Standalone (`TypeScript + Signals + HttpClient + Leaflet.js`)** construído do zero como SPA independente (`localhost:4200` dev com `proxy.conf.json`, e **Render Static Site** em produção apontando para `https://posto-nota-real-pe.onrender.com`), além de preservar `public/` legado durante a transição.
   - Componentes modulares: Dashboard KPIs, Sidebar de Filtros reativos, Mapa Leaflet isolado com detecção automática de GPS/clique e marcador de carro, Cards com badge de **Última Fiscalização**, e Ficha/Rota de Auditoria Completa.
4. **Evolução Cloud (Trilha 2 AWS `CLF-C02`):**
   - `frontend/` no **S3 + CloudFront**, ETL Python em **AWS Lambda + EventBridge (Cron)** gravando em **S3/DynamoDB**, e API via **API Gateway + Lambda**.

---

## ⚠️ 3. Gargalos e Problemas Previstos (Mapeados na Auditoria do Código)

| # | Gargalo / Risco Real Encontrado | Onde Ocorre | Plano de Mitigação |
| :---: | :--- | :--- | :--- |
| **1** | **Instabilidade `502` / Timeout da Overpass API Pública** | `server/server.py` (`fetch_overpass_nearby`) | `overpass-api.de` devolve `502 Bad Gateway` e timeout em raios de `10 km`, derrubando o app para apenas os 20 postos do seed. **Mitigar:** múltiplos espelhos Overpass + cache TTL `15 min` + *snapshot* local pré-gerado (`data/osm_pe_snapshot.json`) / ingestão ANP. |
| **2** | **CORS, Cold Start & Ambiente no Deploy Separado (Angular + Python)** | Render Static Site ↔ Render Web Service Free | API Free dorme após 15 min (`30–60s` *cold start*). **Mitigar:** headers CORS corretos no `server.py`, `environment.prod.ts` apontando para a API Render, estado visual de *loading/warming up* no Angular e fallback elegante. |
| **3** | **Ciclo de Vida Leaflet no Angular (`Zone.js` / Memory Leak)** | Componente `MapViewComponent` | Instâncias `L.map` fora do ciclo Angular podem vazar memória ou não redimensionar (`invalidateSize`). **Mitigar:** inicializar em `afterNextRender`/`ngAfterViewInit`, limpar marcadores em `LayerGroup` e destruir mapa no `ngOnDestroy`. |
| **4** | **I/O Síncrono & Duplicidade de Servidores** | `server/db.js` vs `server/server.py` | Manter Node (`db.js` com `readFileSync`) e Python divergentes gera rotas diferentes. **Mitigar:** manter `server/server.py` como API oficial única e cachear dataset em memória. |
| **5** | **Base Seed Pequena (20 Postos / 11 em Recife)** | `data/seed_dataset.json` & `data/anp_ingestion.py` | Sem base aberta oficial da ANP importada, postos descobertos via OSM ficam sem nota/data oficial (`NAO_AUDITADO`). **Mitigar:** ETL automatizado da planilha aberta da ANP + IPEM-PE cruzando por CNPJ/geolocalização. |

---

## ⚙️ 4. Estrutura do Repositório

```text
posto-nota-real/
├── data/
│   ├── anp_ingestion.py        # Pipeline ETL dos Dados Abertos ANP/IPEM
│   ├── gmaps_scraper.py        # Coletor Google Maps & NLP
│   ├── score_calculator.py     # Algoritmo de Score (0 a 10)
│   └── seed_dataset.json       # Dataset inicial auditado de Pernambuco
├── server/
│   ├── db.js                   # Camada de consulta e estatísticas em JS
│   ├── server.js               # Servidor Node.js Express para Render.com
│   └── server.py               # Servidor Python Nativo ultra-leve
├── public/
│   ├── index.html              # Interface Web Glassmorphism
│   ├── styles.css              # Estilização CSS e Responsividade
│   └── app.js                  # Engine do Mapa Leaflet.js
├── docs/
│   ├── ARQUITETURA_ODIN_POSTO_NOTA_REAL.md
│   └── posto-nota-real-architecture.drawio
├── render.yaml                 # Configuração para Render.com
├── package.json                # Dependências Node.js
└── README.md                   # Documentação oficial do repositório
```
