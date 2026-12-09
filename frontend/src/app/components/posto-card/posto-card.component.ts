import { Component, computed, input, output } from '@angular/core';
import { getLastInspectionInfo, Posto } from '../../models/posto.model';

@Component({
  selector: 'app-posto-card',
  standalone: true,
  template: `
    <article
      class="card"
      [class.card-selected]="highlighted()"
      (click)="selectPosto.emit(posto())"
    >
      <div class="card-top">
        <div class="title-col">
          <h3 class="title">{{ posto().nome_fantasia }}</h3>
          <span class="brand">{{ posto().bandeira }}</span>
        </div>
        <div class="score-pill tabular-nums" [class]="scoreBadgeClass()">
          {{ hasScore() ? posto().score_nota_real : 'S/N' }}
        </div>
      </div>

      <p class="address">
        📍 {{ posto().endereco }} &bull; {{ posto().bairro }}, {{ posto().municipio }}/{{ posto().uf }}
      </p>

      <div class="tags">
        @if (distanceLabel(); as dist) {
          <span class="tag tag-dist tabular-nums">{{ dist }}</span>
        }

        @if (inspection(); as insp) {
          <span class="tag tag-insp tabular-nums">
            📅 Última fiscalização: {{ insp.datePtBr }} ({{ insp.origin }})
          </span>
        } @else {
          <span class="tag tag-pending">
            📅 Sem fiscalização ANP/IPEM vinculada
          </span>
        }

        <span class="tag">ANP: {{ posto().status_anp }}</span>
        @if (posto().nota_anp_estimada; as notaAnp) {
          <span class="tag tabular-nums">🛡️ Nota ANP: {{ notaAnp }}/5</span>
        }
        @if (posto().google_maps?.rating; as gRating) {
          <span class="tag tag-dist tabular-nums">Google: ⭐ {{ gRating }} ({{ posto().google_maps?.user_ratings_total || 0 }})</span>
        }
      </div>

      <div class="card-footer">
        <span class="footer-hint">Ver ficha &amp; rota</span>
        <span class="arrow">&rarr;</span>
      </div>
    </article>
  `,
  styles: `
    .card {
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 12px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      cursor: pointer;
      transition: border-color 0.18s ease, transform 0.15s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .card:hover { border-color: var(--border-active); transform: translateY(-2px); }
    .card-selected { border-color: var(--accent-sky); box-shadow: 0 8px 24px -6px rgba(56, 189, 248, 0.25); }
    .card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .title { font-family: var(--font-display); font-size: 15px; font-weight: 700; line-height: 1.3; }
    .brand { font-size: 12px; font-weight: 600; color: var(--accent-sky); }
    .score-pill {
      font-family: var(--font-mono);
      font-size: 16px;
      font-weight: 700;
      padding: 4px 10px;
      border-radius: 8px;
      min-width: 48px;
      text-align: center;
    }
    .address { font-size: 12.5px; color: var(--text-secondary); }
    .tags { display: flex; flex-wrap: wrap; gap: 6px; }
    .tag {
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid var(--border-subtle);
      color: var(--text-secondary);
    }
    .tag-dist { background: rgba(56, 189, 248, 0.14); border-color: rgba(56, 189, 248, 0.35); color: #7dd3fc; font-weight: 600; }
    .tag-insp { background: var(--audit-green-bg); border-color: var(--audit-green-border); color: var(--audit-green-text); font-weight: 600; }
    .tag-pending { background: var(--audit-neutral-bg); border-color: var(--audit-neutral-border); color: var(--audit-neutral-text); }
    .card-footer {
      margin-top: auto;
      padding-top: 8px;
      border-top: 1px solid var(--border-subtle);
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      font-weight: 600;
      color: var(--accent-sky);
    }
  `
})
export class PostoCardComponent {
  readonly posto = input.required<Posto>();
  readonly highlighted = input<boolean>(false);
  readonly selectPosto = output<Posto>();

  readonly hasScore = computed(() => typeof this.posto().score_nota_real === 'number');
  readonly inspection = computed(() => getLastInspectionInfo(this.posto()));

  readonly distanceLabel = computed(() => {
    const km = this.posto().distancia_km;
    if (km === undefined || km === null) return null;
    return km < 1 ? `📍 A ${Math.round(km * 1000)} m` : `📍 A ${km.toFixed(1)} km`;
  });

  readonly scoreBadgeClass = computed(() => {
    const p = this.posto();
    if (p.status_anp === 'NAO_AUDITADO' || typeof p.score_nota_real !== 'number') {
      return 'score-badge-neutral';
    }
    if (p.status_anp === 'INTERDITADO' || p.score_nota_real < 6.0) return 'score-badge-red';
    if (p.score_nota_real < 8.5) return 'score-badge-amber';
    return 'score-badge-green';
  });
}
