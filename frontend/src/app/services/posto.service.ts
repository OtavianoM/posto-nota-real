import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { Posto, PostosResponse, StatsResponse, GoogleMapsInfo } from '../models/posto.model';

export interface GoogleReviewsResponse {
  success: boolean;
  configured: boolean;
  google_maps?: GoogleMapsInfo;
  error?: string;
}

@Injectable({
  providedIn: 'root'
})
export class PostoService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiBaseUrl;

  getStats(): Observable<StatsResponse> {
    return this.http.get<StatsResponse>(`${this.baseUrl}/api/stats`);
  }

  getPostosByMunicipio(municipio: string): Observable<PostosResponse> {
    const params = new HttpParams()
      .set('municipio', municipio)
      .set('bandeira', 'TODAS')
      .set('minScore', '0');

    return this.http.get<PostosResponse>(`${this.baseUrl}/api/postos`, { params });
  }

  getNearbyPostos(lat: number, lng: number, radiusMeters = 5000): Observable<PostosResponse> {
    const params = new HttpParams()
      .set('lat', lat.toString())
      .set('lng', lng.toString())
      .set('radius', radiusMeters.toString());

    return this.http.get<PostosResponse>(`${this.baseUrl}/api/postos/nearby`, { params });
  }

  fetchGoogleReviews(posto: Posto): Observable<GoogleReviewsResponse> {
    const params = new HttpParams()
      .set('name', posto.nome_fantasia || '')
      .set('address', posto.endereco || '')
      .set('municipio', posto.municipio || 'Recife')
      .set('lat', String(posto.lat))
      .set('lng', String(posto.lng));

    return this.http.get<GoogleReviewsResponse>(
      `${this.baseUrl}/api/postos/${encodeURIComponent(posto.id)}/google-reviews`,
      { params }
    );
  }
}
