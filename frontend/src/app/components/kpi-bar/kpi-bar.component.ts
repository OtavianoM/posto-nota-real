import { Component, input } from '@angular/core';
import { StatsSummary } from '../../models/posto.model';

@Component({
  selector: 'app-kpi-bar',
  standalone: true,
  template: `
    <section class="kpi-grid" aria-label="Indicadores Gerais em Pernambuco">
      <article class="kpi-tile">
        <span class="kpi-label">Base Oficial ANP (PE)</span>
        <strong class="kpi-value tabular-nums">{{ stats()?.total_postos ?? '--' }}</strong>
        <span class="kpi-sub">Postos nos municípios-chave</span>
      </article>

      <article class="kpi-tile">
        <span class="kpi-label">Autorizados ANP</span>
        <strong class="kpi-value kpi-ok tabular-nums">{{ stats()?.autorizados_anp ?? '--' }}</strong>
        <span class="kpi-sub">Licença SIMP ativa</span>
      </article>

      <article class="kpi-tile">
        <span class="kpi-label">Interditados / Risco</span>
        <strong class="kpi-value kpi-danger tabular-nums">{{ stats()?.interditados_anp ?? '--' }}</strong>
        <span class="kpi-sub">Adulteração ou lacre</span>
      </article>

      <article class="kpi-tile">
        <span class="kpi-label">Exibidos no Radar</span>
        <strong class="kpi-value kpi-sky tabular-nums">{{ visibleCount() }}</strong>
        <span class="kpi-sub">Média auditada: {{ stats()?.media_score_estado ?? '--' }}/10</span>
      </article>
    </section>
  `,
  styles: `
    .kpi-grid {
      max-width: 1400px;
      margin: 18px auto 12px;
      padding: 0 20px;
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 12px;
    }
    .kpi-tile {
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 12px;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .kpi-label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-secondary);
      font-weight: 600;
    }
    .kpi-value {
      font-family: var(--font-mono);
      font-size: 26px;
      font-weight: 700;
      line-height: 1.15;
      color: var(--text-primary);
    }
    .kpi-ok { color: var(--audit-green-text); }
    .kpi-danger { color: var(--audit-red-text); }
    .kpi-sky { color: var(--accent-sky); }
    .kpi-sub {
      font-size: 12px;
      color: var(--text-muted);
    }
    @media (max-width: 900px) {
      .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 480px) {
      .kpi-grid { padding: 0 12px; gap: 8px; }
      .kpi-tile { padding: 12px; }
      .kpi-value { font-size: 22px; }
    }
  `
})
export class KpiBarComponent {
  readonly stats = input<StatsSummary | null>(null);
  readonly visibleCount = input<number>(0);
}
