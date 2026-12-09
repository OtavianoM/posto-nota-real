import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AppComponent } from './app.component';
import { formatDatePtBr, getLastInspectionInfo, Posto } from './models/posto.model';

describe('Posto Nota Real Angular App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should format inspection dates in PT-BR and pick the latest agency', () => {
    expect(formatDatePtBr('2026-08-02')).toBe('02/08/2026');
    const mockPosto = {
      id: 'p1',
      cnpj: '00',
      razao_social: 'Teste',
      nome_fantasia: 'Posto Teste',
      bandeira: 'Shell',
      endereco: 'Av Caxanga',
      bairro: 'Iputinga',
      municipio: 'Recife',
      uf: 'PE',
      lat: -8.017,
      lng: -34.942,
      status_anp: 'AUTORIZADO',
      licenca_anp_numero: '123',
      historico_anp: {
        autuacoes_24m: 0,
        interdicoes_qualidade: false,
        ultima_fiscalizacao: '2026-07-15',
        status_combustivel: 'CONFORME'
      },
      fiscalizacao_ipem: {
        bombas_testadas: 8,
        bombas_aprovadas: 8,
        bombas_lacradas_erro: 0,
        ultima_afericao: '2026-08-02',
        status_metrologico: 'APROVADO'
      },
      score_nota_real: 9.8,
      classificacao: 'CONFIAVEL_EXCELENTE'
    } as Posto;

    const info = getLastInspectionInfo(mockPosto);
    expect(info?.datePtBr).toBe('02/08/2026');
    expect(info?.origin).toBe('IPEM-PE');
  });
});
