# ⛽ Posto Nota Real Pernambuco (`posto-nota-real`)

> **Plataforma Independente de Auditoria e Pontuação Determinística (0.0 a 10.0) de Postos de Combustíveis em Pernambuco**  
> 🚧 **Status:** Projeto autoral de portfólio em desenvolvimento ativo (MVP funcional em evolução)  
> 🌐 **Demo em Produção:** [https://posto-nota-real-pe.onrender.com](https://posto-nota-real-pe.onrender.com)  
> 📐 **Arquitetura & Gargalos:** [`docs/ARQUITETURA_ODIN_POSTO_NOTA_REAL.md`](./docs/ARQUITETURA_ODIN_POSTO_NOTA_REAL.md) | [`docs/posto-nota-real-architecture.drawio`](./docs/posto-nota-real-architecture.drawio)

![Python](https://img.shields.io/badge/Python-3.x_Native-3776AB?style=flat-square&logo=python&logoColor=white)
![Angular](https://img.shields.io/badge/Angular-19_Standalone_+_Signals-DD0031?style=flat-square&logo=angular&logoColor=white)
![Leaflet](https://img.shields.io/badge/Leaflet.js-Geospatial_Maps-199900?style=flat-square&logo=leaflet&logoColor=white)
![Tests](https://img.shields.io/badge/Unit_Tests-7%2F7_Passing_(0.28s)-2ea44f?style=flat-square)
![LGPD](https://img.shields.io/badge/Compliance-LGPD_Public_Data-0A66C2?style=flat-square)

---

## 🎯 Problema de Negócio

Selos comerciais privados de indicação de postos exibem apenas estabelecimentos patrocinadores, gerando viés comercial e deixando o consumidor vulnerável a fraudes como **adulteração química (metanol/solventes)** e **bomba baixa (fraude metrológica)**.

O **Posto Nota Real PE** resolve esse problema cruzando bases públicas oficiais de fiscalização com geolocalização e análise NLP de resenhas comunitárias para entregar uma **nota auditável e determinística de 0.0 a 10.0** — sem patrocínios e sem fabricar dados ausentes.

---

## 🏗️ Arquitetura Ponta a Ponta

```mermaid
flowchart LR
    subgraph ETL["1. ETL & Scoring (Python - data/)"]
        ANP["ANP (SIMP / Autuações)"] --> ING["anp_ingestion.py"]
        IPEM["IPEM-PE (Metrologia)"] --> ING
        SEFAZ["SEFAZ-PE (Status IE)"] --> ING
        GMAPS["Google Maps + NLP"] --> SCR["gmaps_scraper.py\n(Haversine < 100m)"]
        ING --> SCORE["score_calculator.py\n(0.0 a 10.0)"]
        SCR --> SCORE
    end

    subgraph API["2. Backend Resiliente (server/server.py)"]
        SCORE --> MEM["Seed Auditado\n+ Snapshot Local (475 postos PE)"]
        MEM --> HTTP["HTTP REST API\n/api/postos | /nearby | /stats | /health"]
        OVP["Multi-Mirror Overpass API\n(3 espelhos + Cache TTL 900s)"] -. Fallback Automático .-> HTTP
    end

    subgraph WEB["3. Frontend Desacoplado (frontend/)"]
        HTTP --> ANG["Angular 19 Standalone\nTypeScript + Signals"]
        ANG --> MAP["Leaflet.js\nGPS + Marcadores + Ficha da Verdade"]
    end
```

- **Diagrama editável (Draw.io):** [`docs/posto-nota-real-architecture.drawio`](./docs/posto-nota-real-architecture.drawio)
- **Especificação técnica & Mapa de 5 Gargalos Reais:** [`docs/ARQUITETURA_ODIN_POSTO_NOTA_REAL.md`](./docs/ARQUITETURA_ODIN_POSTO_NOTA_REAL.md)

---

## 🧠 Decisões Arquiteturais (ADRs & Trade-offs)

| Decisão | Por que foi escolhida | Trade-off aceito |
| :--- | :--- | :--- |
| **Python 3 Nativo (`server/server.py` + `data/`)** | O núcleo do problema é ETL de dados públicos heterogêneos (CSV/XLSX ANP, Haversine, NLP). Python nativo entregou **baixo footprint de memória (< 512 MB RAM)** e deploy instantâneo no Free Tier (Render), evitando overhead de JVM no MVP. | Evolução planejada para Serverless AWS (`Lambda + API Gateway + DynamoDB/S3`) ou serviço Java 21 caso escale para telemetria em tempo real. |
| **Consolidação em API Única (`server.py`)** | Na auditoria técnica, descontinuou-se o uso concorrente do servidor Node.js (`db.js` com `readFileSync`) para eliminar divergência de rotas e I/O síncrono duplicado. | Fonte única da verdade no backend. |
| **Evolução para Angular 19 Standalone + Signals (`frontend/`)** | O MVP iniciou em HTML/JS puro (`public/`) para validar a dor rapidamente e foi desacoplado para **Angular 19 + TypeScript + Signals** para garantir tipagem forte, reatividade limpa e controle estrito do ciclo de vida do Leaflet (`ngAfterViewInit`/`ngOnDestroy`, prevenindo memory leaks). | Maior estrutura inicial em troca de manutenibilidade e deploy independente (Static Site). |
| **Resiliência Geoespacial em 3 Camadas** | A Overpass API pública apresentou instabilidade (`502 Bad Gateway` / timeout) em produção. Mitigado com: **(1) 3 espelhos Overpass → (2) Cache em memória TTL 900s → (3) Snapshot local pré-gerado (`data/osm_pe_snapshot.json` com 475 postos em PE / 198 em Recife)**. | Menor SLA que provedores pagos de mapas; camada geoespacial desacoplada para futura evolução. |
| **Score Determinístico & Integridade Jurídica (LGPD)** | Pontuação transparente em 4 pilares (ANP Cadastral `3.0` + Qualidade/Autuações `3.0` + IPEM `2.0` + Google/NLP `2.0`) usando apenas dados públicos oficiais. Postos sem match oficial são marcados explicitamente como `NAO_AUDITADO`, **nunca fabricando notas ou datas de fiscalização**. | Sem "caixa preta" de IA em domínio regulatório sensível. |

---

## 🛡️ Qualidade & Testes Automatizados

A suíte em [`tests/test_server.py`](./tests/test_server.py) valida comportamento defensivo real (**7/7 testes passando em 0.28s**):

- Seleção da data mais recente de fiscalização entre ANP e IPEM-PE (`test_enrich_inspection_metadata_prefers_latest_date_between_anp_and_ipem`).
- Garantia estrita de **nunca fabricar datas ou notas** quando ausentes (`test_enrich_inspection_metadata_handles_missing_dates_without_fabricating`).
- Parse de elementos `node`/`way` da Overpass API com enriquecimento sem dados falsos (`test_parse_overpass_elements_supports_way_center_and_enriches_seed_without_fake_dates`).
- Cache por município + fallback automático para seed/snapshot em falha da Overpass (`test_get_postos_for_municipio_uses_cache_and_falls_back_to_seed_on_overpass_error`).
- Cobertura geográfica do snapshot local de PE (475 postos em memória) e análise NLP de alertas comunitários.

```bash
# Executar suíte de testes unitários
python -m unittest discover -s tests -v
```

---

## 🚀 Como Executar Localmente

### 1. Backend API (Python 3 — Porta `8090`)
```bash
python server/server.py
```
Endpoints principais: `GET /api/health` • `GET /api/stats` • `GET /api/postos?municipio=Recife` • `GET /api/postos/nearby?lat=-8.05&lng=-34.90`

### 2. Frontend Angular 19 (Porta `4200` com proxy para `/api`)
```bash
cd frontend
npm install
npm start
```

---

## 📁 Estrutura do Repositório

```text
posto-nota-real/
├── data/                # ETL ANP/IPEM, NLP Google Maps, Score Engine e Snapshot OSM (475 postos PE)
├── server/              # API HTTP Python resiliente (multi-mirror Overpass + cache TTL + CORS)
├── frontend/            # SPA Angular 19 Standalone (TypeScript + Signals + Leaflet.js)
├── tests/               # Testes unitários de integridade, cache, NLP e fallback
├── docs/                # Especificação de arquitetura técnica e diagrama editável (.drawio)
└── render.yaml          # Infraestrutura declarativa para deploy contínuo no Render.com
```
