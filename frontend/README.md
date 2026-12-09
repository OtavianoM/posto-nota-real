# ⛽ Posto Nota Real PE — Frontend Angular (SPA Separada)

Frontend oficial em **Angular 19 (Standalone + Signals + Leaflet)** consumindo a REST API Python do `posto-nota-real`.

## 🚀 Rodando Localmente (Modo Separado)
1. Suba o backend Python (porta `8090`):
   ```bash
   python server/server.py
   ```
2. Suba o frontend Angular (porta `4200`, com proxy automático `/api` → `http://localhost:8090`):
   ```bash
   cd frontend
   npm start
   ```
3. Acesse: `http://localhost:4200`

## 🏗️ Build de Produção & Deploy Separado no Render (Static Site)
- **Root Directory:** `frontend`
- **Build Command:** `npm ci && npm run build`
- **Publish Directory:** `dist/posto-nota-real-web/browser`
- **Rewrite Rule (SPA Fallback):** `/*` → `/index.html` (`Rewrite`)
- **API de Produção configurada em:** `src/environments/environment.prod.ts` (`https://posto-nota-real-pe.onrender.com`)
