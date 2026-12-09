import { Component, HostListener, computed, input, output } from '@angular/core';
import { formatDatePtBr, getLastInspectionInfo, Posto } from '../../models/posto.model';

@Component({
  selector: 'app-posto-detail-modal',
  standalone: true,
  template: `
    @if (posto(); as p) {
      <div class="overlay" (click)="close.emit()">
        <div class="dialog" (click)="$event.stopPropagation()" role="dialog" aria-modal="true">
          <button type="button" class="btn-close" (click)="close.emit()" aria-label="Fechar">&times;</button>

          <header class="dialog-header">
            <div>
              <h2>{{ p.nome_fantasia }}</h2>
              <p class="sub">{{ p.razao_social }} &bull; CNPJ: {{ p.cnpj }}</p>
            </div>
            <div class="score-wrap">
              <span class="score-badge tabular-nums" [class]="scoreBadgeClass()">
                {{ hasScore() ? p.score_nota_real + ' / 10' : 'S/N' }}
              </span>
              <span class="score-caption">{{ hasScore() ? 'Score Nota Real' : 'Aguardando Auditoria' }}</span>
            </div>
          </header>

          <div class="inspection-banner tabular-nums">
            📅 <strong>Última Fiscalização Registrada:</strong>
            @if (inspection(); as insp) {
              <span>{{ insp.datePtBr }} ({{ insp.origin }})</span>
            } @else {
              <span>Sem registro ANP/IPEM vinculado (mapeamento OpenStreetMap)</span>
            }
          </div>

          <div class="sections">
            <section class="section">
              <h3>📍 Localização &amp; Cadastro Oficial</h3>
              <p>{{ p.endereco }} &bull; {{ p.bairro }}, {{ p.municipio }}/{{ p.uf }} &bull; CEP: {{ p.cep || 'N/I' }}</p>
              <p>Licença ANP: <strong>{{ p.licenca_anp_numero }}</strong> | SEFAZ-PE: <strong>{{ p.sefaz_pe?.inscricao_estadual || 'N/I' }} ({{ p.sefaz_pe?.status_ie || 'N/I' }})</strong></p>
              <a
                class="maps-link"
                [href]="'https://www.google.com/maps/search/?api=1&query=' + p.lat + ',' + p.lng"
                target="_blank"
                rel="noopener noreferrer"
              >
                🗺️ Abrir no Google Maps / Traçar Rota &rarr;
              </a>
            </section>

            <section class="section">
              <h3>⛽ Fiscalização de Qualidade ANP</h3>
              <p>Status ANP: <strong>{{ p.status_anp }}</strong></p>
              <p class="tabular-nums">Última Fiscalização ANP: <strong>{{ anpDate() }}</strong> | Autuações (24m): <strong>{{ p.historico_anp?.autuacoes_24m ?? 'N/I' }}</strong></p>
              <p class="muted">Resultado: {{ p.historico_anp?.status_combustivel || 'N/I' }}</p>
              <a
                class="maps-link"
                [href]="anpComVoceUrl()"
                target="_blank"
                rel="noopener noreferrer"
              >
                🏛️ Conferir Nota &amp; Fiscalização no ANP Com Você &rarr;
              </a>
            </section>

            <section class="section">
              <h3>📐 Metrologia de Bombas IPEM-PE / INMETRO</h3>
              <p class="tabular-nums">Última Aferição IPEM-PE: <strong>{{ ipemDate() }}</strong></p>
              <p class="tabular-nums">Testadas: <strong>{{ p.fiscalizacao_ipem?.bombas_testadas ?? 'N/I' }}</strong> | Aprovadas: <strong>{{ p.fiscalizacao_ipem?.bombas_aprovadas ?? 'N/I' }}</strong> | Lacradas: <strong>{{ p.fiscalizacao_ipem?.bombas_lacradas_erro ?? 'N/I' }}</strong></p>
              <p class="muted">Parecer: {{ p.fiscalizacao_ipem?.status_metrologico || 'N/I' }}</p>
            </section>

            <section class="section">
              <div class="section-head-row">
                <h3>🌐 Reputação Google Maps &amp; NLP</h3>
                <button
                  type="button"
                  class="btn-google-sync"
                  [disabled]="googleLoading()"
                  (click)="fetchGoogle.emit(p)"
                >
                  {{ googleLoading() ? '⏳ Buscando...' : '⭐ Buscar Avaliações Google' }}
                </button>
              </div>
              <p class="tabular-nums">Nota Google: <strong>⭐ {{ p.google_maps?.rating ?? 'N/I' }}</strong> ({{ p.google_maps?.user_ratings_total ?? 0 }} avaliações)</p>
              <p>Análise NLP: <strong>{{ p.google_maps?.reviews_sentiment || 'NAO_COLETADO' }}</strong></p>
              @if (googleError(); as gErr) {
                <div class="alert-box">{{ gErr }}</div>
              }
              @if (p.google_maps?.alertas_comunidade?.length) {
                <div class="alert-box">
                  ⚠️ <strong>Alertas Detectados:</strong> {{ p.google_maps?.alertas_comunidade?.join(', ') }}
                </div>
              }
              @if (p.google_maps?.reviews_preview?.length) {
                <div class="reviews-list">
                  @for (rev of p.google_maps?.reviews_preview; track $index) {
                    <p class="muted"><strong>{{ rev.author }} (⭐ {{ rev.rating ?? '-' }}):</strong> "{{ rev.text }}"</p>
                  }
                </div>
              }
            </section>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .overlay {
      position: fixed;
      inset: 0;
      background: rgba(8, 13, 22, 0.84);
      backdrop-filter: blur(8px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      z-index: 2000;
    }
    .dialog {
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 14px;
      width: 100%;
      max-width: 660px;
      max-height: 90vh;
      overflow-y: auto;
      padding: 24px;
      position: relative;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.6);
    }
    .btn-close {
      position: absolute;
      top: 10px;
      right: 12px;
      width: 40px;
      height: 40px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid var(--border-subtle);
      border-radius: 8px;
      color: var(--text-secondary);
      font-size: 24px;
      cursor: pointer;
    }
    @media (max-width: 640px) {
      .overlay { padding: 10px; }
      .dialog { padding: 18px 14px; max-height: 92dvh; }
      .dialog-header { flex-direction: column; gap: 10px; }
      .score-wrap { text-align: left; }
    }
    .dialog-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--border-subtle);
      margin-bottom: 14px;
    }
    .dialog-header h2 { font-family: var(--font-display); font-size: 20px; padding-right: 24px; }
    .sub { font-size: 12.5px; color: var(--text-secondary); margin-top: 2px; }
    .score-wrap { text-align: right; flex-shrink: 0; }
    .score-badge { font-family: var(--font-mono); font-size: 20px; font-weight: 700; padding: 5px 12px; border-radius: 8px; display: inline-block; }
    .score-caption { display: block; font-size: 11px; color: var(--text-muted); margin-top: 4px; }
    .inspection-banner {
      background: var(--audit-green-bg);
      border: 1px solid var(--audit-green-border);
      color: var(--audit-green-text);
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 13px;
      margin-bottom: 14px;
    }
    .sections { display: flex; flex-direction: column; gap: 12px; }
    .section {
      padding: 12px 14px;
      border-radius: 10px;
      background: var(--bg-canvas);
      border: 1px solid var(--border-subtle);
      font-size: 13px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .section h3 { font-family: var(--font-display); font-size: 13.5px; color: var(--accent-sky); margin-bottom: 2px; }
    .muted { font-size: 12px; color: var(--text-secondary); }
    .maps-link { color: var(--accent-sky); font-weight: 600; font-size: 12.5px; text-decoration: none; margin-top: 4px; }
    .maps-link:hover { text-decoration: underline; }
    .section-head-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
    .btn-google-sync {
      background: rgba(56, 189, 248, 0.14);
      border: 1px solid rgba(56, 189, 248, 0.35);
      color: var(--accent-sky);
      border-radius: 6px;
      padding: 4px 10px;
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .btn-google-sync:disabled { opacity: 0.6; cursor: wait; }
    .reviews-list { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--border-subtle); }
    .alert-box {
      margin-top: 6px;
      padding: 8px 10px;
      border-radius: 6px;
      background: var(--audit-red-bg);
      border: 1px solid var(--audit-red-border);
      color: var(--audit-red-text);
      font-size: 12px;
    }
  `
})
export class PostoDetailModalComponent {
  readonly posto = input<Posto | null>(null);
  readonly googleLoading = input<boolean>(false);
  readonly googleError = input<string | null>(null);
  readonly close = output<void>();
  readonly fetchGoogle = output<Posto>();

  readonly hasScore = computed(() => {
    const p = this.posto();
    return Boolean(p && typeof p.score_nota_real === 'number');
  });

  readonly inspection = computed(() => {
    const p = this.posto();
    return p ? getLastInspectionInfo(p) : null;
  });

  readonly anpDate = computed(() => formatDatePtBr(this.posto()?.historico_anp?.ultima_fiscalizacao) ?? 'Sem registro vinculado');
  readonly ipemDate = computed(() => formatDatePtBr(this.posto()?.fiscalizacao_ipem?.ultima_afericao) ?? 'Sem registro vinculado');
  readonly anpComVoceUrl = computed(() => {
    const mun = encodeURIComponent((this.posto()?.municipio || 'RECIFE').toUpperCase());
    return `https://anpcomvcpostos.anp.gov.br/ordsdw/r/sfi_apex/anpcomvcpostos/postos-mapa?p6_municipio=${mun}&p6_uf=PE`;
  });

  readonly scoreBadgeClass = computed(() => {
    const p = this.posto();
    if (!p || p.status_anp === 'NAO_AUDITADO' || typeof p.score_nota_real !== 'number') return 'score-badge-neutral';
    if (p.status_anp === 'INTERDITADO' || p.score_nota_real < 6.0) return 'score-badge-red';
    if (p.score_nota_real < 8.5) return 'score-badge-amber';
    return 'score-badge-green';
  });

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.posto()) {
      this.close.emit();
    }
  }
}
