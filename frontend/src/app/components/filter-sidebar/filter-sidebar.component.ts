import { Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FilterState } from '../../models/posto.model';

@Component({
  selector: 'app-filter-sidebar',
  standalone: true,
  imports: [FormsModule],
  template: `
    <aside class="sidebar">
      <section class="panel">
        <div class="panel-head">
          <h2>Filtros de Auditoria</h2>
          @if (nearbyActive()) {
            <button type="button" class="link-reset" (click)="resetNearby.emit()">Voltar ao Município</button>
          }
        </div>

        <div class="field">
          <label for="f-municipio">Município em PE</label>
          <select
            id="f-municipio"
            class="control"
            [ngModel]="filters().municipio"
            (ngModelChange)="onMunicipioChanged($event)"
          >
            <option value="Recife">Recife</option>
            <option value="Olinda">Olinda</option>
            <option value="Jaboatão dos Guararapes">Jaboatão dos Guararapes</option>
            <option value="Caruaru">Caruaru</option>
            <option value="Petrolina">Petrolina</option>
            <option value="Camaragibe">Camaragibe</option>
            <option value="Paulista">Paulista</option>
            <option value="TODOS">Todos (Base Auditada)</option>
          </select>
        </div>

        <div class="field">
          <label for="f-bandeira">Bandeira Comercial</label>
          <select
            id="f-bandeira"
            class="control"
            [ngModel]="filters().bandeira"
            (ngModelChange)="updateField('bandeira', $event)"
          >
            <option value="TODAS">Todas as Bandeiras</option>
            <option value="Shell">Shell</option>
            <option value="Vibra">Vibra / Petrobras BR</option>
            <option value="Ipiranga">Ipiranga</option>
            <option value="Branca">Bandeira Branca</option>
          </select>
        </div>

        <div class="field">
          <label for="f-score">Pontuação Mínima</label>
          <select
            id="f-score"
            class="control"
            [ngModel]="filters().minScore"
            (ngModelChange)="updateField('minScore', $event)"
          >
            <option value="0">Todos (Auditados + OSM)</option>
            <option value="8.0">Confiáveis (&ge; 8.0)</option>
            <option value="6.0">Regulares (&ge; 6.0)</option>
            <option value="0.1">Somente Alerta (&lt; 6.0)</option>
          </select>
        </div>

        <div class="field">
          <label for="f-search">Nome, Rua ou Bairro</label>
          <input
            id="f-search"
            type="text"
            class="control"
            placeholder="Ex: Caxangá, Iputinga, Boa Viagem..."
            [ngModel]="filters().search"
            (ngModelChange)="updateField('search', $event)"
          />
        </div>

        <label class="checkbox-row">
          <input
            type="checkbox"
            [ngModel]="filters().onlyInspected"
            (ngModelChange)="updateField('onlyInspected', $event)"
          />
          <span>Somente com data de fiscalização</span>
        </label>

        <div class="actions">
          <button type="button" class="btn btn-gps" (click)="locateGps.emit()">
            {{ gpsLoading() ? 'Obtendo GPS...' : '🚗 Postos Perto de Mim (5 km)' }}
          </button>
          <button type="button" class="btn btn-refresh" (click)="refreshData.emit()">
            Recarregar Dados
          </button>
        </div>
      </section>

      <section class="panel legend">
        <h3>Escala Nota Real (0–10)</h3>
        <div class="legend-row">
          <span class="pill score-badge-green">8.5–10</span>
          <span>Confiável ANP + IPEM-PE</span>
        </div>
        <div class="legend-row">
          <span class="pill score-badge-amber">6.0–8.4</span>
          <span>Regular / Atenção Leve</span>
        </div>
        <div class="legend-row">
          <span class="pill score-badge-red">0.0–5.9</span>
          <span>Risco / Interditado</span>
        </div>
        <div class="legend-row">
          <span class="pill score-badge-neutral">S/N</span>
          <span>Mapeado OSM (sem auditoria ANP)</span>
        </div>
      </section>
    </aside>
  `,
  styles: `
    .sidebar { display: flex; flex-direction: column; gap: 16px; }
    .panel {
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 12px;
      padding: 18px;
    }
    .panel-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 14px;
    }
    .panel-head h2, .legend h3 {
      font-family: var(--font-display);
      font-size: 15px;
      font-weight: 700;
    }
    .legend h3 { margin-bottom: 12px; }
    .link-reset {
      background: none;
      border: none;
      color: var(--accent-sky);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .field { margin-bottom: 12px; }
    .field label {
      display: block;
      font-size: 12px;
      color: var(--text-secondary);
      font-weight: 600;
      margin-bottom: 5px;
    }
    .control {
      width: 100%;
      background: var(--bg-canvas);
      border: 1px solid var(--border-subtle);
      border-radius: 8px;
      padding: 9px 11px;
      color: var(--text-primary);
      font-family: var(--font-sans);
      font-size: 13px;
      outline: none;
      transition: border-color 0.15s ease;
    }
    .control:focus { border-color: var(--accent-sky); }
    .checkbox-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12.5px;
      color: var(--text-secondary);
      margin: 10px 0 14px;
      cursor: pointer;
    }
    .actions { display: flex; flex-direction: column; gap: 8px; }
    .btn {
      width: 100%;
      border: none;
      border-radius: 8px;
      padding: 10px 12px;
      font-family: var(--font-sans);
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: transform 0.12s ease, opacity 0.15s ease;
    }
    .btn:active { transform: scale(0.98); }
    .btn-gps { background: var(--accent-sky-strong); color: #ffffff; }
    .btn-gps:hover { opacity: 0.92; }
    .btn-refresh {
      background: transparent;
      border: 1px solid var(--border-subtle);
      color: var(--text-primary);
    }
    .btn-refresh:hover { border-color: var(--accent-sky); color: var(--accent-sky); }
    .legend { display: flex; flex-direction: column; gap: 9px; }
    .legend-row { display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--text-secondary); }
    .pill {
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 6px;
      min-width: 58px;
      text-align: center;
    }
  `
})
export class FilterSidebarComponent {
  readonly filters = input.required<FilterState>();
  readonly nearbyActive = input<boolean>(false);
  readonly gpsLoading = input<boolean>(false);

  readonly filtersChange = output<FilterState>();
  readonly municipioChange = output<string>();
  readonly locateGps = output<void>();
  readonly resetNearby = output<void>();
  readonly refreshData = output<void>();

  updateField<K extends keyof FilterState>(field: K, value: FilterState[K]): void {
    this.filtersChange.emit({ ...this.filters(), [field]: value });
  }

  onMunicipioChanged(municipio: string): void {
    this.filtersChange.emit({ ...this.filters(), municipio });
    this.municipioChange.emit(municipio);
  }
}
