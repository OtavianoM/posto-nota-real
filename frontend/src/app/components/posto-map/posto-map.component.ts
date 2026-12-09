import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  effect,
  input,
  output,
  viewChild
} from '@angular/core';
import * as L from 'leaflet';
import { getLastInspectionInfo, Posto } from '../../models/posto.model';

export interface Coordinates {
  lat: number;
  lng: number;
  label?: string;
}

@Component({
  selector: 'app-posto-map',
  standalone: true,
  template: `
    <section class="map-shell">
      <div class="map-header">
        <div>
          <h2>🗺️ Mapa de Confiabilidade em Pernambuco</h2>
          <p class="map-tip">
            Ative o GPS ou <strong>clique no mapa</strong> para posicionar o carro e listar os postos num raio de 5 km.
          </p>
        </div>
        <span class="map-status tabular-nums">{{ statusText() }}</span>
      </div>
      <div #mapHost class="map-canvas" role="region" aria-label="Mapa de Postos em Pernambuco"></div>
    </section>
  `,
  styles: `
    .map-shell {
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 12px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .map-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      flex-wrap: wrap;
    }
    .map-header h2 {
      font-family: var(--font-display);
      font-size: 17px;
      font-weight: 700;
    }
    .map-tip {
      font-size: 12px;
      color: var(--accent-sky);
      margin-top: 2px;
    }
    .map-status {
      font-size: 12px;
      color: var(--text-secondary);
      background: var(--bg-canvas);
      border: 1px solid var(--border-subtle);
      padding: 4px 10px;
      border-radius: 999px;
    }
    .map-canvas {
      height: 410px;
      width: 100%;
      border-radius: 10px;
      border: 1px solid var(--border-subtle);
      overflow: hidden;
      background: #0b1322;
    }
    @media (max-width: 640px) {
      .map-shell { padding: 12px; }
      .map-canvas { height: 300px; }
    }
  `
})
export class PostoMapComponent implements AfterViewInit, OnDestroy {
  readonly postos = input<Posto[]>([]);
  readonly carPosition = input<Coordinates | null>(null);
  readonly statusText = input<string>('Carregando postos...');

  readonly mapClick = output<Coordinates>();
  readonly selectPosto = output<Posto>();

  private readonly mapHost = viewChild.required<ElementRef<HTMLDivElement>>('mapHost');
  private map: L.Map | null = null;
  private markersLayer: L.LayerGroup | null = null;
  private carMarker: L.Marker | null = null;

  constructor() {
    effect(() => {
      const list = this.postos();
      const car = this.carPosition();
      if (!this.map || !this.markersLayer) return;
      this.renderMarkers(list, car);
      this.renderCarMarker(car);
    });
  }

  ngAfterViewInit(): void {
    const el = this.mapHost().nativeElement;
    this.map = L.map(el).setView([-8.04756, -34.89623], 12);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19
    }).addTo(this.map);

    this.markersLayer = L.layerGroup().addTo(this.map);

    this.map.on('click', (evt: L.LeafletMouseEvent) => {
      this.mapClick.emit({
        lat: evt.latlng.lat,
        lng: evt.latlng.lng,
        label: 'Carro Posicionado no Mapa'
      });
    });

    this.renderMarkers(this.postos(), this.carPosition());
    this.renderCarMarker(this.carPosition());
  }

  ngOnDestroy(): void {
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
  }

  private renderCarMarker(car: Coordinates | null): void {
    if (!this.map) return;
    if (this.carMarker) {
      this.map.removeLayer(this.carMarker);
      this.carMarker = null;
    }
    if (!car) return;

    const icon = L.divIcon({
      className: 'custom-car-pin',
      html: `<div class="car-pin-wrapper"><div class="pulse-ring"></div><div class="car-box">🚗</div></div>`,
      iconSize: [44, 44],
      iconAnchor: [22, 22]
    });

    this.carMarker = L.marker([car.lat, car.lng], { icon }).addTo(this.map);
    this.carMarker.bindPopup(`<strong>🚗 ${car.label ?? 'Seu Carro'}</strong><br><small>Raio de 5 km</small>`).openPopup();
    this.map.setView([car.lat, car.lng], 14);
  }

  private renderMarkers(postos: Posto[], car: Coordinates | null): void {
    if (!this.map || !this.markersLayer) return;
    this.markersLayer.clearLayers();

    const bounds: L.LatLngTuple[] = [];
    if (car) bounds.push([car.lat, car.lng]);

    for (const p of postos) {
      const hasScore = typeof p.score_nota_real === 'number';
      const color = this.resolveMarkerColor(p);
      const scoreText = hasScore ? String(p.score_nota_real) : 'S/N';
      const insp = getLastInspectionInfo(p);

      const icon = L.divIcon({
        className: 'custom-map-pin',
        html: `<div style="background:${color};color:#fff;font-weight:700;font-family:'JetBrains Mono',monospace;padding:3px 7px;border-radius:7px;border:2px solid #fff;font-size:11px;box-shadow:0 4px 10px rgba(0,0,0,0.4);">${scoreText}</div>`,
        iconSize: [42, 28],
        iconAnchor: [21, 14]
      });

      const marker = L.marker([p.lat, p.lng], { icon }).addTo(this.markersLayer);
      const distLine = p.distancia_km !== undefined
        ? `<div style="font-size:11px;color:#0284c7;font-weight:700;margin-top:2px;">📍 A ${p.distancia_km < 1 ? Math.round(p.distancia_km * 1000) + ' m' : p.distancia_km.toFixed(1) + ' km'}</div>`
        : '';
      const inspLine = insp
        ? `📅 Última fiscalização: ${insp.datePtBr} (${insp.origin})`
        : '📅 Sem fiscalização vinculada';

      marker.bindPopup(`
        <div style="font-family:system-ui,sans-serif;font-size:12.5px;min-width:200px;">
          <strong style="color:#0f172a;">${p.nome_fantasia}</strong><br>
          <span style="color:#475569;">${p.bandeira} &bull; ${p.bairro}</span><br>
          <div style="color:#047857;font-weight:600;margin-top:4px;">${inspLine}</div>
          ${distLine}
          <div style="margin-top:6px;display:flex;justify-content:space-between;align-items:center;">
            <span style="background:${color};color:#fff;padding:2px 7px;border-radius:4px;font-weight:700;">
              ${hasScore ? 'Nota: ' + p.score_nota_real + '/10' : 'Sem Auditoria'}
            </span>
          </div>
        </div>
      `);

      marker.on('click', () => {
        this.selectPosto.emit(p);
      });

      bounds.push([p.lat, p.lng]);
    }

    if (bounds.length > 0 && !car) {
      this.map.fitBounds(bounds, { padding: [36, 36] });
    }
  }

  private resolveMarkerColor(p: Posto): string {
    if (p.status_anp === 'NAO_AUDITADO' || typeof p.score_nota_real !== 'number') return '#64748b';
    if (p.status_anp === 'INTERDITADO' || p.score_nota_real < 6.0) return '#ef4444';
    if (p.score_nota_real < 8.5) return '#f59e0b';
    return '#10b981';
  }
}
