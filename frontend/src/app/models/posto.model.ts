export interface HistoricoAnp {
  autuacoes_24m: number | null;
  interdicoes_qualidade: boolean | null;
  ultima_fiscalizacao: string | null;
  status_combustivel: string | null;
}

export interface FiscalizacaoIpem {
  bombas_testadas: number | null;
  bombas_aprovadas: number | null;
  bombas_lacradas_erro: number | null;
  ultima_afericao: string | null;
  status_metrologico: string | null;
}

export interface SefazPe {
  inscricao_estadual: string | null;
  status_ie: string | null;
}

export interface GoogleReviewPreview {
  author: string;
  rating: number | null;
  text: string;
}

export interface GoogleMapsInfo {
  rating: number | null;
  user_ratings_total: number;
  place_id?: string;
  reviews_sentiment: string;
  alertas_comunidade: string[];
  reviews_preview?: GoogleReviewPreview[];
}

export interface Posto {
  id: string;
  cnpj: string;
  razao_social: string;
  nome_fantasia: string;
  bandeira: string;
  endereco: string;
  bairro: string;
  municipio: string;
  uf: string;
  cep?: string;
  lat: number;
  lng: number;
  auditoria_oficial?: boolean;
  nota_anp_estimada?: number;
  status_anp: string;
  licenca_anp_numero: string;
  ultima_fiscalizacao_geral?: string | null;
  ultima_fiscalizacao_orgao?: string | null;
  historico_anp?: HistoricoAnp;
  fiscalizacao_ipem?: FiscalizacaoIpem;
  sefaz_pe?: SefazPe;
  google_maps?: GoogleMapsInfo;
  score_nota_real: number | null;
  classificacao: string;
  distancia_km?: number;
}

export interface StatsSummary {
  total_postos: number;
  autorizados_anp: number;
  interditados_anp: number;
  media_score_estado: number;
  municipios_cobertos?: string[];
}

export interface StatsResponse {
  success: boolean;
  stats: StatsSummary;
}

export interface PostosResponse {
  success: boolean;
  count: number;
  source?: string;
  overpass_warning?: string | null;
  data: Posto[];
}

export interface FilterState {
  municipio: string;
  bandeira: string;
  minScore: string;
  search: string;
  onlyInspected: boolean;
}

export interface LastInspectionInfo {
  isoDate: string;
  datePtBr: string;
  origin: string;
}

export function formatDatePtBr(isoDate?: string | null): string | null {
  if (!isoDate || typeof isoDate !== 'string') return null;
  const parts = isoDate.trim().split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function getLastInspectionInfo(p: Posto): LastInspectionInfo | null {
  const anpDate = p.historico_anp?.ultima_fiscalizacao ?? null;
  const ipemDate = p.fiscalizacao_ipem?.ultima_afericao ?? null;
  let isoDate = p.ultima_fiscalizacao_geral ?? null;
  let origin = p.ultima_fiscalizacao_orgao ?? null;

  if (!isoDate) {
    if (anpDate && ipemDate) {
      isoDate = anpDate >= ipemDate ? anpDate : ipemDate;
      origin = anpDate >= ipemDate ? 'ANP' : 'IPEM-PE';
    } else if (anpDate) {
      isoDate = anpDate;
      origin = 'ANP';
    } else if (ipemDate) {
      isoDate = ipemDate;
      origin = 'IPEM-PE';
    }
  }

  if (!isoDate) return null;
  return {
    isoDate,
    datePtBr: formatDatePtBr(isoDate) ?? isoDate,
    origin: origin ?? 'ANP/IPEM'
  };
}
