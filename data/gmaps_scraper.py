"""
ODIN PLATFORM - POSTO NOTA REAL (PERNAMBUCO)
Módulo Google Maps Scraper & NLP Sentiment Engine.
"""

import json
import os
import math
import urllib.error
import urllib.request

PFX = "** [GoogleMapsScraperService] * "
GMAPS_CACHE_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "raw", "google_places_cache.json")


def load_google_cache():
    if not os.path.exists(GMAPS_CACHE_PATH):
        return {}
    try:
        with open(GMAPS_CACHE_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def save_google_cache(cache):
    os.makedirs(os.path.dirname(GMAPS_CACHE_PATH), exist_ok=True)
    with open(GMAPS_CACHE_PATH, "w", encoding="utf-8") as f:
        json.dump(cache, f, ensure_ascii=False, indent=2)


def fetch_google_place_reviews(posto, api_key, force_refresh=False):
    """Consulta Places API (New) com locationBias, aplica NLP nas resenhas e salva em cache."""
    posto_id = posto.get("id")
    cache = load_google_cache()
    if not force_refresh and posto_id and posto_id in cache:
        return cache[posto_id], None

    if not api_key:
        return None, "GOOGLE_PLACES_API_KEY não configurada no arquivo .env"

    nome = posto.get("nome_fantasia") or posto.get("razao_social") or "Posto de Combustível"
    endereco = posto.get("endereco") or ""
    municipio = posto.get("municipio") or "Recife"
    lat = posto.get("lat")
    lng = posto.get("lng")

    payload = {
        "textQuery": f"Posto {nome} {endereco} {municipio} PE",
        "languageCode": "pt-BR",
        "maxResultCount": 1,
    }
    if lat is not None and lng is not None:
        payload["locationBias"] = {
            "circle": {
                "center": {"latitude": float(lat), "longitude": float(lng)},
                "radius": 1200.0,
            }
        }

    req = urllib.request.Request(
        "https://places.googleapis.com/v1/places:searchText",
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={
            "Content-Type": "application/json",
            "X-Goog-Api-Key": api_key,
            "X-Goog-FieldMask": "places.id,places.displayName,places.rating,places.userRatingCount,places.reviews",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="ignore")
        return None, f"Erro Google Places HTTP {e.code}: {err_body[:240]}"
    except Exception as e:
        return None, f"Erro ao consultar Google Places: {e}"

    places = data.get("places") or []
    if not places:
        return None, "Posto não localizado no Google Places"

    place = places[0]
    raw_reviews = place.get("reviews") or []
    review_texts = []
    reviews_preview = []
    for rev in raw_reviews:
        text = ((rev.get("text") or {}).get("text") or (rev.get("originalText") or {}).get("text") or "").strip()
        if text:
            review_texts.append(text)
            reviews_preview.append({
                "author": ((rev.get("authorAttribution") or {}).get("displayName")) or "Motorista",
                "rating": rev.get("rating"),
                "text": text[:240],
            })

    nlp = perform_nlp_sentiment_analysis(review_texts) if review_texts else {"sentiment": "SEM_COMENTARIOS", "alertas": []}
    result = {
        "place_id": place.get("id"),
        "display_name": (place.get("displayName") or {}).get("text"),
        "rating": place.get("rating"),
        "user_ratings_total": place.get("userRatingCount") or 0,
        "reviews_sentiment": nlp["sentiment"],
        "alertas_comunidade": nlp["alertas"],
        "reviews_preview": reviews_preview[:3],
    }

    if posto_id:
        cache[posto_id] = result
        save_google_cache(cache)

    return result, None

def haversine_distance(lat1, lon1, lat2, lon2):
    R = 6371000
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)

    a = math.sin(delta_phi / 2.0)**2 + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2.0)**2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return R * c

def perform_nlp_sentiment_analysis(reviews_list):
    alert_keywords = ["batizada", "batizado", "engasgou", "falhando", "metanol", "bomba baixa", "fraude", "agua no tanque", "adulterada"]
    alerts_found = []
    
    for review in reviews_list:
        review_lower = review.lower()
        for kw in alert_keywords:
            if kw in review_lower:
                alerts_found.append(f"Alerta NLP: menção a '{kw}' em resenha do Google Maps")

    sentiment = "POSITIVO"
    if len(alerts_found) > 0:
        sentiment = "CRITICO_NEGATIVO" if len(alerts_found) > 1 else "ATENCAO_ALERTAS"
        
    return {
        "sentiment": sentiment,
        "alertas": alerts_found
    }

def match_gmaps_with_anp(gmaps_place, anp_dataset):
    print(f"{PFX}[TRACE] executando fuzzy matching para place: {gmaps_place.get('nome')}")
    best_match = None
    min_dist = float('inf')

    for post in anp_dataset:
        dist = haversine_distance(gmaps_place['lat'], gmaps_place['lng'], post['lat'], post['lng'])
        if dist < 100 and dist < min_dist:
            min_dist = dist
            best_match = post

    if best_match:
        print(f"{PFX}[TRACE] match encontrado com sucesso! CNPJ: {best_match['cnpj']} (distancia: {round(min_dist, 1)}m)")
    else:
        print(f"{PFX}[WARNING] nenhum match oficial ANP dentro do raio de 100m")

    return best_match

if __name__ == "__main__":
    test_place = {
        "nome": "Posto Shell Agamenon",
        "lat": -8.04756,
        "lng": -34.89623
    }
    
    with open(os.path.join(os.path.dirname(__file__), "seed_dataset.json"), "r", encoding="utf-8") as f:
        anp_data = json.load(f)

    match_gmaps_with_anp(test_place, anp_data)
