import { Component, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { PostoService } from '../../services/posto.service';
import { FilterState, Posto, StatsSummary, getLastInspectionInfo } from '../../models/posto.model';
import { KpiBarComponent } from '../../components/kpi-bar/kpi-bar.component';
import { FilterSidebarComponent } from '../../components/filter-sidebar/filter-sidebar.component';
import { Coordinates, PostoMapComponent } from '../../components/posto-map/posto-map.component';
import { PostoCardComponent } from '../../components/posto-card/posto-card.component';
import { PostoDetailModalComponent } from '../../components/posto-detail-modal/posto-detail-modal.component';

const PAGE_BATCH_SIZE = 24;

@Component({
  selector: 'app-radar-page',
  standalone: true,
  imports: [
    KpiBarComponent,
    FilterSidebarComponent,
    PostoMapComponent,
    PostoCardComponent,
    PostoDetailModalComponent
  ],
  template: `
    <header class="topbar" id="top-anchor">
      <div class="topbar-inner">
        <div class="brand">
          <span class="brand-mark">⛽</span>
          <div>
            <h1>POSTO NOTA REAL <span class="badge-pe">PERNAMBUCO</span></h1>
            <p class="subtitle">Auditoria Independente ANP &bull; IPEM-PE &bull; OpenStreetMap</p>
          </div>
        </div>
        <div class="topbar-actions">
          <button type="button" class="btn-gps-top" (click)="locateByGps()">
            {{ gpsLoading() ? '⏳ Obtendo GPS...' : '🚗 Localizar Meu Carro' }}
          </button>
          <span class="pill-live">Angular SPA</span>
        </div>
      </div>
    </header>

    <app-kpi-bar [stats]="stats()" [visibleCount]="filteredPostos().length" />

    <main class="workspace">
      <div class="sidebar-col">
        <app-filter-sidebar
          [filters]="filters()"
          [nearbyActive]="nearbyActive()"
          [gpsLoading]="gpsLoading()"
          (filtersChange)="onFiltersChange($event)"
          (municipioChange)="loadMunicipio($event)"
          (locateGps)="locateByGps()"
          (resetNearby)="exitNearbyMode()"
          (refreshData)="refreshCurrentView()"
        />
      </div>

      <section class="main-col">
        @if (errorMsg(); as err) {
          <div class="alert-banner">{{ err }}</div>
        }

        <app-posto-map
          [postos]="filteredPostos()"
          [carPosition]="carPos()"
          [statusText]="mapStatusText()"
          (mapClick)="loadNearby($event)"
          (selectPosto)="openPosto($event)"
        />

        <section class="list-section">
          <div class="list-header">
            <h2>📋 Ranking &amp; Última Fiscalização</h2>
            @if (loading()) {
              <span class="loading-chip">Sincronizando dados...</span>
            } @else {
              <span class="list-count tabular-nums">
                Mostrando {{ displayedPostos().length }} de {{ filteredPostos().length }}
              </span>
            }
          </div>

          @if (!loading() && filteredPostos().length === 0) {
            <div class="empty-state">
              Nenhum posto encontrado com esses filtros. Tente selecionar "Todos (Auditados + OSM)" na pontuação mínima.
            </div>
          } @else {
            <div class="cards-grid">
              @for (p of displayedPostos(); track p.id) {
                <app-posto-card
                  [posto]="p"
                  [highlighted]="selectedPosto()?.id === p.id"
                  (selectPosto)="openPosto($event)"
                />
              }
            </div>

            @if (hasMoreCards()) {
              <div class="load-more-row">
                <button type="button" class="btn-load-more" (click)="showMoreCards()">
                  Mostrar mais postos (+{{ remainingCount() }})
                </button>
                <button type="button" class="btn-load-all" (click)="showAllCards()">
                  Ver todos ({{ filteredPostos().length }})
                </button>
              </div>
            }
          }
        </section>
      </section>
    </main>

    @if (showBackToTop()) {
      <button
        type="button"
        class="btn-back-to-top"
        (click)="scrollToTop()"
        aria-label="Voltar ao topo da página"
        title="Voltar para o topo e mapa"
      >
        <span aria-hidden="true">↑</span> Topo
      </button>
    }

    <app-posto-detail-modal
      [posto]="selectedPosto()"
      [googleLoading]="googleLoading()"
      [googleError]="googleError()"
      (close)="closeModal()"
      (fetchGoogle)="loadGoogleReviews($event)"
    />
  `,
  styles: `
    .topbar {
      background: rgba(15, 23, 42, 0.92);
      backdrop-filter: blur(10px);
      border-bottom: 1px solid var(--border-subtle);
      position: sticky;
      top: 0;
      z-index: 1000;
    }
    .topbar-inner {
      max-width: 1400px;
      margin: 0 auto;
      padding: 12px 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand-mark { font-size: 26px; }
    .brand h1 { font-family: var(--font-display); font-size: 18px; font-weight: 800; letter-spacing: -0.01em; }
    .badge-pe {
      font-size: 11px;
      background: rgba(56, 189, 248, 0.16);
      color: var(--accent-sky);
      border: 1px solid rgba(56, 189, 248, 0.35);
      padding: 2px 8px;
      border-radius: 6px;
      vertical-align: middle;
    }
    .subtitle { font-size: 12px; color: var(--text-secondary); }
    .topbar-actions { display: flex; align-items: center; gap: 10px; }
    .btn-gps-top {
      background: var(--accent-sky-strong);
      color: #ffffff;
      border: none;
      border-radius: 999px;
      padding: 9px 14px;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .pill-live {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--audit-green-text);
      background: var(--audit-green-bg);
      border: 1px solid var(--audit-green-border);
      padding: 4px 10px;
      border-radius: 999px;
    }
    .workspace {
      max-width: 1400px;
      margin: 12px auto 64px;
      padding: 0 20px;
      display: grid;
      grid-template-columns: 310px 1fr;
      gap: 20px;
      align-items: start;
      overflow-x: hidden;
    }
    .sidebar-col { min-width: 0; }
    .main-col { display: flex; flex-direction: column; gap: 20px; min-width: 0; }
    .alert-banner {
      background: var(--audit-amber-bg);
      border: 1px solid var(--audit-amber-border);
      color: var(--audit-amber-text);
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 13px;
    }
    .list-header { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
    .list-header h2 { font-family: var(--font-display); font-size: 17px; font-weight: 700; }
    .list-count { font-size: 12px; color: var(--text-secondary); }
    .loading-chip { font-size: 12px; color: var(--accent-sky); }
    .cards-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
      gap: 14px;
    }
    .load-more-row {
      margin-top: 18px;
      display: flex;
      justify-content: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .btn-load-more, .btn-load-all {
      border-radius: 10px;
      padding: 10px 16px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }
    .btn-load-more {
      background: var(--accent-sky-strong);
      color: #ffffff;
      border: none;
    }
    .btn-load-all {
      background: var(--bg-surface);
      color: var(--text-primary);
      border: 1px solid var(--border-subtle);
    }
    .empty-state {
      background: var(--bg-surface);
      border: 1px dashed var(--border-subtle);
      border-radius: 12px;
      padding: 36px 20px;
      text-align: center;
      color: var(--text-secondary);
      font-size: 14px;
    }
    .btn-back-to-top {
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: 1500;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 44px;
      padding: 10px 16px;
      border-radius: 999px;
      background: var(--accent-sky-strong);
      color: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.25);
      font-family: var(--font-display);
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 10px 26px rgba(2, 132, 199, 0.45);
      transition: transform 0.15s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.15s ease;
    }
    .btn-back-to-top:hover { transform: translateY(-2px); }
    .btn-back-to-top:active { transform: scale(0.96); }
    @media (max-width: 960px) {
      .workspace { grid-template-columns: 1fr; padding: 0 12px; gap: 16px; }
      .main-col { order: 1; }
      .sidebar-col { order: 2; }
    }
    @media (max-width: 600px) {
      .topbar-inner { padding: 10px 12px; }
      .brand h1 { font-size: 16px; }
      .pill-live { display: none; }
      .btn-gps-top { width: 100%; justify-content: center; text-align: center; }
      .topbar-actions { width: 100%; }
      .btn-back-to-top { right: 14px; bottom: 14px; }
    }
  `
})
export class RadarPageComponent implements OnInit {
  private readonly postoService = inject(PostoService);

  readonly stats = signal<StatsSummary | null>(null);
  readonly rawPostos = signal<Posto[]>([]);
  readonly selectedPosto = signal<Posto | null>(null);
  readonly carPos = signal<Coordinates | null>(null);
  readonly nearbyActive = signal<boolean>(false);
  readonly loading = signal<boolean>(false);
  readonly gpsLoading = signal<boolean>(false);
  readonly googleLoading = signal<boolean>(false);
  readonly googleError = signal<string | null>(null);
  readonly warningText = signal<string | null>(null);
  readonly errorMsg = signal<string | null>(null);
  readonly visibleLimit = signal<number>(PAGE_BATCH_SIZE);
  readonly showBackToTop = signal<boolean>(false);

  readonly filters = signal<FilterState>({
    municipio: 'Recife',
    bandeira: 'TODAS',
    minScore: '0',
    search: '',
    onlyInspected: false
  });

  readonly filteredPostos = computed(() => {
    const f = this.filters();
    const minScoreNum = parseFloat(f.minScore || '0');
    const search = f.search.trim().toLowerCase();

    return this.rawPostos().filter((p) => {
      if (f.bandeira !== 'TODAS' && !p.bandeira.toLowerCase().includes(f.bandeira.toLowerCase())) {
        return false;
      }

      if (minScoreNum > 0) {
        if (typeof p.score_nota_real !== 'number') return false;
        if (f.minScore === '0.1') {
          if (p.score_nota_real >= 6.0) return false;
        } else if (p.score_nota_real < minScoreNum) {
          return false;
        }
      }

      if (f.onlyInspected && !getLastInspectionInfo(p)) {
        return false;
      }

      if (search) {
        const hay = `${p.nome_fantasia} ${p.endereco} ${p.bairro} ${p.razao_social}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }

      return true;
    });
  });

  readonly displayedPostos = computed(() => this.filteredPostos().slice(0, this.visibleLimit()));
  readonly hasMoreCards = computed(() => this.filteredPostos().length > this.visibleLimit());
  readonly remainingCount = computed(() => Math.min(PAGE_BATCH_SIZE, this.filteredPostos().length - this.visibleLimit()));

  readonly mapStatusText = computed(() => {
    const list = this.filteredPostos();
    const audited = list.filter((p) => p.status_anp !== 'NAO_AUDITADO').length;
    const scope = this.nearbyActive() ? 'raio 5 km' : this.filters().municipio;
    const postosLabel = list.length === 1 ? '1 posto' : `${list.length} postos`;
    const auditedLabel = audited === 1 ? '1 auditado' : `${audited} auditados`;
    const base = `${postosLabel} em ${scope} (${auditedLabel})`;
    return this.warningText() ? `${base} • modo contingência` : base;
  });

  @HostListener('window:scroll')
  onWindowScroll(): void {
    this.showBackToTop.set(window.scrollY > 220);
  }

  ngOnInit(): void {
    this.postoService.getStats().subscribe({
      next: (res) => {
        if (res.success) this.stats.set(res.stats);
      },
      error: () => {
        this.errorMsg.set('API Python está iniciando (cold start no Render ou servidor local desligado).');
      }
    });

    this.loadMunicipio(this.filters().municipio);
  }

  onFiltersChange(next: FilterState): void {
    this.filters.set(next);
    this.visibleLimit.set(PAGE_BATCH_SIZE);
  }

  showMoreCards(): void {
    this.visibleLimit.update((v) => v + PAGE_BATCH_SIZE);
  }

  showAllCards(): void {
    this.visibleLimit.set(this.filteredPostos().length);
  }

  scrollToTop(): void {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  loadMunicipio(municipio: string): void {
    this.nearbyActive.set(false);
    this.carPos.set(null);
    this.visibleLimit.set(PAGE_BATCH_SIZE);
    this.loading.set(true);
    this.errorMsg.set(null);

    this.postoService.getPostosByMunicipio(municipio).subscribe({
      next: (res) => {
        this.rawPostos.set(res.data || []);
        this.warningText.set(res.overpass_warning ?? null);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.errorMsg.set('Não foi possível conectar na API de postos (/api/postos).');
      }
    });
  }

  loadNearby(coords: Coordinates): void {
    this.nearbyActive.set(true);
    this.carPos.set(coords);
    this.visibleLimit.set(PAGE_BATCH_SIZE);
    this.loading.set(true);
    this.errorMsg.set(null);

    this.postoService.getNearbyPostos(coords.lat, coords.lng, 5000).subscribe({
      next: (res) => {
        this.rawPostos.set(res.data || []);
        this.warningText.set(res.overpass_warning ?? null);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.errorMsg.set('Erro ao consultar postos próximos via GPS.');
      }
    });
  }

  locateByGps(): void {
    if (!navigator.geolocation) {
      this.errorMsg.set('Geolocalização não suportada pelo navegador. Clique diretamente no mapa.');
      return;
    }

    this.gpsLoading.set(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.gpsLoading.set(false);
        this.loadNearby({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'Seu Carro (GPS)'
        });
      },
      () => {
        this.gpsLoading.set(false);
        this.errorMsg.set('Permissão de GPS negada. Clique em qualquer ponto do mapa para buscar num raio de 5 km.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }

  exitNearbyMode(): void {
    this.loadMunicipio(this.filters().municipio);
  }

  refreshCurrentView(): void {
    const car = this.carPos();
    if (this.nearbyActive() && car) {
      this.loadNearby(car);
    } else {
      this.loadMunicipio(this.filters().municipio);
    }
  }

  openPosto(posto: Posto): void {
    this.googleError.set(null);
    this.selectedPosto.set(posto);
  }

  closeModal(): void {
    this.googleError.set(null);
    this.googleLoading.set(false);
    this.selectedPosto.set(null);
  }

  loadGoogleReviews(posto: Posto): void {
    this.googleLoading.set(true);
    this.googleError.set(null);

    this.postoService.fetchGoogleReviews(posto).subscribe({
      next: (res) => {
        this.googleLoading.set(false);
        if (!res.success || !res.google_maps) {
          this.googleError.set(res.error || 'Chave Google Places API não configurada no arquivo .env.');
          return;
        }
        const updated: Posto = { ...posto, google_maps: res.google_maps };
        this.selectedPosto.set(updated);
        this.rawPostos.update((list) => list.map((item) => (item.id === posto.id ? updated : item)));
      },
      error: () => {
        this.googleLoading.set(false);
        this.googleError.set('Erro ao consultar avaliações do Google na API.');
      }
    });
  }
}
