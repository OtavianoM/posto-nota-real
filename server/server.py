"""
ODIN PLATFORM - POSTO NOTA REAL (PERNAMBUCO)
Servidor Web REST API em Python Nativo com Suporte a Overpass API (OSM Live Engine).
"""

import http.server
import socketserver
import os
import json
import urllib.parse
import urllib.request
import sys
import math
import time
import hmac
import hashlib
import base64

if sys.stdout.encoding != 'utf-8':
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass

PORT = int(os.environ.get("PORT", 8090))
SERVER_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(SERVER_DIR)
DATA_DIR = os.path.join(ROOT_DIR, "data")
PUBLIC_DIR = os.path.join(ROOT_DIR, "public")
ENV_PATH = os.path.join(ROOT_DIR, ".env")
DATASET_PATH = os.path.join(DATA_DIR, "seed_dataset.json")
ANP_DATASET_PATH = os.path.join(DATA_DIR, "anp_pe_postos.json")
OSM_SNAPSHOT_PATH = os.path.join(DATA_DIR, "osm_pe_snapshot.json")

if DATA_DIR not in sys.path:
    sys.path.insert(0, DATA_DIR)

import gmaps_scraper  # noqa: E402


def get_google_places_api_key():
    """Lê GOOGLE_PLACES_API_KEY do ambiente ou do .env na raiz (permite preencher sem reiniciar)."""
    env_key = os.environ.get("GOOGLE_PLACES_API_KEY", "").strip()
    if env_key:
        return env_key
    if os.path.exists(ENV_PATH):
        try:
            with open(ENV_PATH, "r", encoding="utf-8") as f:
                for raw_line in f:
                    line = raw_line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    if k.strip() == "GOOGLE_PLACES_API_KEY":
                        return v.strip().strip('"').strip("'")
        except Exception:
            pass
    return ""

PFX = "** [PostoNotaRealPyServer] * "

# Token & Security Settings
JWT_SECRET = os.environ.get("JWT_SECRET", "posto_nota_real_token_secret_luma_123_2026")
TOKEN_EXPIRATION_SEC = int(os.environ.get("TOKEN_EXPIRATION_SECONDS", "600")) # 10 Minutos
BRUTE_FORCE_MAP = {} # client_ip -> {"failed_count": int, "locked_until": float}
MAX_FAILED_ATTEMPTS = 5
LOCKOUT_DURATION_SEC = 15 * 60 # 15 Minutos

def base64url_encode(data_bytes):
    return base64.urlsafe_b64encode(data_bytes).rstrip(b'=').decode('utf-8')

def base64url_decode(data_str):
    padding = '=' * (4 - (len(data_str) % 4))
    return base64.urlsafe_b64decode(data_str + padding)

def generate_jwt_token(username):
    header_json = json.dumps({"alg": "HS256", "typ": "JWT"}).encode('utf-8')
    header_b64 = base64url_encode(header_json)
    
    now = int(time.time())
    payload_json = json.dumps({
        "user": username,
        "iat": now,
        "exp": now + TOKEN_EXPIRATION_SEC
    }).encode('utf-8')
    payload_b64 = base64url_encode(payload_json)
    
    signature = hmac.new(
        JWT_SECRET.encode('utf-8'),
        f"{header_b64}.{payload_b64}".encode('utf-8'),
        hashlib.sha256
    ).digest()
    sig_b64 = base64url_encode(signature)
    
    return f"{header_b64}.{payload_b64}.{sig_b64}"

def verify_jwt_token(token):
    if not token or not isinstance(token, str):
        return None
    parts = token.split('.')
    if len(parts) != 3:
        return None
    header_b64, payload_b64, sig_b64 = parts
    
    expected_sig = hmac.new(
        JWT_SECRET.encode('utf-8'),
        f"{header_b64}.{payload_b64}".encode('utf-8'),
        hashlib.sha256
    ).digest()
    expected_sig_b64 = base64url_encode(expected_sig)
    
    if not hmac.compare_digest(sig_b64, expected_sig_b64):
        return None
        
    try:
        payload_bytes = base64url_decode(payload_b64)
        payload = json.loads(payload_bytes.decode('utf-8'))
        now = int(time.time())
        if payload.get("exp", 0) < now:
            return None # Expired Token
        return payload
    except Exception:
        return None

def _parse_iso_date(date_str):
    if not date_str or not isinstance(date_str, str):
        return None
    parts = date_str.strip().split("-")
    if len(parts) != 3:
        return None
    return date_str.strip() if all(p.isdigit() for p in parts) else None


def enrich_inspection_metadata(posto):
    """Calcula a data da última fiscalização conhecida (ANP ou IPEM-PE) sem inventar datas."""
    anp_date = _parse_iso_date((posto.get("historico_anp") or {}).get("ultima_fiscalizacao"))
    ipem_date = _parse_iso_date((posto.get("fiscalizacao_ipem") or {}).get("ultima_afericao"))

    candidates = []
    if anp_date:
        candidates.append((anp_date, "ANP"))
    if ipem_date:
        candidates.append((ipem_date, "IPEM-PE"))

    if candidates:
        latest_date, latest_source = max(candidates, key=lambda item: item[0])
    else:
        latest_date, latest_source = None, None

    enriched = dict(posto)
    enriched["ultima_fiscalizacao_geral"] = latest_date
    enriched["ultima_fiscalizacao_orgao"] = latest_source
    enriched.setdefault("auditoria_oficial", bool(latest_date))

    g_cache = gmaps_scraper.load_google_cache()
    cached_g = g_cache.get(enriched.get("id"))
    if cached_g:
        enriched["google_maps"] = cached_g

    return enriched


_DATASET_CACHE = {"path": None, "mtime": None, "data": None}


def load_dataset():
    target_path = ANP_DATASET_PATH if os.path.exists(ANP_DATASET_PATH) else DATASET_PATH
    if not os.path.exists(target_path):
        return []
    mtime = os.path.getmtime(target_path)
    if _DATASET_CACHE["path"] == target_path and _DATASET_CACHE["mtime"] == mtime and _DATASET_CACHE["data"] is not None:
        return _DATASET_CACHE["data"]
    with open(target_path, 'r', encoding='utf-8') as f:
        enriched = [enrich_inspection_metadata(p) for p in json.load(f)]
    _DATASET_CACHE.update({"path": target_path, "mtime": mtime, "data": enriched})
    return enriched


def haversine_km(lat1, lon1, lat2, lon2):
    R = 6371
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat/2)**2 + math.cos(math.radians(lat1))*math.cos(math.radians(lat2))*math.sin(dlon/2)**2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1-a))
    return R * c


def _extract_osm_coordinates(el):
    lat = el.get("lat")
    lng = el.get("lon")
    if lat is not None and lng is not None:
        return lat, lng
    center = el.get("center") or {}
    return center.get("lat"), center.get("lon")


def parse_overpass_elements(elements, seed_postos, default_city="Pernambuco"):
    """Converte elementos (node/way/relation) do OSM e enriquece com dados oficiais quando houver match."""
    postos = []
    matched_seed_ids = set()

    for idx, el in enumerate(elements):
        el_lat, el_lng = _extract_osm_coordinates(el)
        if el_lat is None or el_lng is None:
            continue

        tags = el.get('tags', {})
        name = tags.get('name') or tags.get('operator') or f"Posto de Combustível #{idx+1}"
        brand = tags.get('brand') or tags.get('operator') or "Não informada"
        street = tags.get('addr:street') or "Via local (OpenStreetMap)"
        suburb = tags.get('addr:suburb') or tags.get('addr:district') or f"{default_city} / Região"
        city = tags.get('addr:city') or default_city

        # Verifica se existe posto oficial auditado num raio de 150m para não duplicar nem inventar data
        best_seed = None
        best_dist_km = 0.15
        for sp in seed_postos:
            d = haversine_km(el_lat, el_lng, sp['lat'], sp['lng'])
            if d < best_dist_km:
                best_dist_km = d
                best_seed = sp

        if best_seed and best_seed.get('id') not in matched_seed_ids:
            matched_seed_ids.add(best_seed.get('id'))
            postos.append(enrich_inspection_metadata(best_seed))
            continue
        if best_seed:
            continue

        postos.append(enrich_inspection_metadata({
            "id": f"osm-{el.get('type', 'node')}-{el['id']}",
            "cnpj": "Não vinculado à base ANP",
            "razao_social": f"{name.upper()} (Mapeamento OSM)",
            "nome_fantasia": name,
            "bandeira": brand,
            "endereco": street,
            "bairro": suburb,
            "municipio": city,
            "uf": "PE",
            "lat": el_lat,
            "lng": el_lng,
            "auditoria_oficial": False,
            "status_anp": "NAO_AUDITADO",
            "licenca_anp_numero": "Pendente cruzamento ANP",
            "historico_anp": {
                "autuacoes_24m": None,
                "interdicoes_qualidade": None,
                "ultima_fiscalizacao": None,
                "status_combustivel": "Sem fiscalização ANP vinculada nesta base"
            },
            "fiscalizacao_ipem": {
                "bombas_testadas": None,
                "bombas_aprovadas": None,
                "bombas_lacradas_erro": None,
                "ultima_afericao": None,
                "status_metrologico": "Sem aferição IPEM-PE vinculada nesta base"
            },
            "sefaz_pe": {
                "inscricao_estadual": "Não consultada",
                "status_ie": "Pendente"
            },
            "google_maps": {
                "rating": None,
                "user_ratings_total": 0,
                "reviews_sentiment": "SEM_DADOS",
                "alertas_comunidade": []
            },
            "score_nota_real": None,
            "classificacao": "PENDENTE_AUDITORIA"
        }))
    return postos, matched_seed_ids


MUNICIPIO_CENTERS = {
    "recife": {"nome": "Recife", "lat": -8.04756, "lng": -34.89623, "radius_m": 10000},
    "olinda": {"nome": "Olinda", "lat": -8.0089, "lng": -34.8553, "radius_m": 6000},
    "jaboatão dos guararapes": {"nome": "Jaboatão dos Guararapes", "lat": -8.1400, "lng": -34.9600, "radius_m": 9000},
    "jaboatao dos guararapes": {"nome": "Jaboatão dos Guararapes", "lat": -8.1400, "lng": -34.9600, "radius_m": 9000},
    "caruaru": {"nome": "Caruaru", "lat": -8.2833, "lng": -35.9761, "radius_m": 8000},
    "petrolina": {"nome": "Petrolina", "lat": -9.3891, "lng": -40.5030, "radius_m": 9000},
    "camaragibe": {"nome": "Camaragibe", "lat": -8.0235, "lng": -34.9782, "radius_m": 5000},
    "paulista": {"nome": "Paulista", "lat": -7.9408, "lng": -34.8731, "radius_m": 7000},
}
MUNICIPIO_CACHE_TTL_SEC = 900
MUNICIPIO_OVERPASS_CACHE = {}
_OSM_SNAPSHOT_ELEMENTS_CACHE = None
OVERPASS_ENDPOINTS = (
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass-api.de/api/interpreter",
)


def _load_osm_snapshot_elements():
    """Carrega em memória os postos OSM salvos no snapshot local de PE."""
    global _OSM_SNAPSHOT_ELEMENTS_CACHE
    if _OSM_SNAPSHOT_ELEMENTS_CACHE is not None:
        return _OSM_SNAPSHOT_ELEMENTS_CACHE
    if not os.path.exists(OSM_SNAPSHOT_PATH):
        _OSM_SNAPSHOT_ELEMENTS_CACHE = []
        return _OSM_SNAPSHOT_ELEMENTS_CACHE
    try:
        with open(OSM_SNAPSHOT_PATH, "r", encoding="utf-8") as f:
            _OSM_SNAPSHOT_ELEMENTS_CACHE = json.load(f).get("elements", [])
            print(f"{PFX}[TRACE] Snapshot local OSM PE carregado: {len(_OSM_SNAPSHOT_ELEMENTS_CACHE)} postos em memória.")
    except Exception as e:
        print(f"{PFX}[WARNING] Falha ao ler snapshot local OSM: {e}")
        _OSM_SNAPSHOT_ELEMENTS_CACHE = []
    return _OSM_SNAPSHOT_ELEMENTS_CACHE


def _radius_to_bbox(lat, lng, radius_m):
    lat_delta = (radius_m / 1000.0) / 111.0
    cos_lat = max(0.2, abs(math.cos(math.radians(lat))))
    lng_delta = (radius_m / 1000.0) / (111.0 * cos_lat)
    return f"{lat - lat_delta:.5f},{lng - lng_delta:.5f},{lat + lat_delta:.5f},{lng + lng_delta:.5f}"


def fetch_overpass_nearby(lat, lng, radius_m=5000, seed_postos=None, default_city="Pernambuco", filter_seed_city=None):
    # Prioridade 1: snapshot local pré-sincronizado de PE (0ms, imune a 502/timeout externo)
    snapshot_els = _load_osm_snapshot_elements()
    if snapshot_els:
        radius_km = radius_m / 1000.0
        nearby_els = []
        for el in snapshot_els:
            el_lat, el_lng = _extract_osm_coordinates(el)
            if el_lat is None or el_lng is None:
                continue
            if haversine_km(lat, lng, el_lat, el_lng) <= radius_km:
                if filter_seed_city:
                    addr_city = (el.get("tags") or {}).get("addr:city")
                    if addr_city and addr_city.strip().lower() != filter_seed_city.lower():
                        continue
                nearby_els.append(el)
        if nearby_els:
            postos, matched_ids = parse_overpass_elements(nearby_els, seed_postos or [], default_city=default_city)
            return postos, matched_ids, None

    # Fallback/Regiões fora do snapshot: Overpass API com bbox rápido e múltiplos espelhos
    bbox = _radius_to_bbox(lat, lng, radius_m)
    query = f'[out:json][timeout:18];nwr["amenity"="fuel"]({bbox});out center qt;'
    last_error = None
    for endpoint in OVERPASS_ENDPOINTS:
        url = f"{endpoint}?data=" + urllib.parse.quote(query)
        print(f"{PFX}[TRACE] consultando Overpass ({endpoint}) para ({lat}, {lng}) raio={radius_m}m...")
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'PostoNotaRealPE/1.1'})
            with urllib.request.urlopen(req, timeout=16) as response:
                res = json.loads(response.read().decode('utf-8'))
                elements = res.get('elements', [])
                print(f"{PFX}[TRACE] {endpoint} retornou {len(elements)} elementos (node/way/rel)!")
                postos, matched_ids = parse_overpass_elements(elements, seed_postos or [], default_city=default_city)
                return postos, matched_ids, None
        except Exception as e:
            last_error = str(e)
            print(f"{PFX}[WARNING] Falha em {endpoint}: {e}")

    return [], set(), last_error


def merge_overpass_with_seed(lat, lng, radius_m, seed_postos, default_city="Pernambuco", filter_seed_city=None):
    """Combina postos reais da Overpass API / Snapshot com a base auditada local sem duplicar."""
    live_postos, matched_ids, overpass_error = fetch_overpass_nearby(
        lat, lng, radius_m, seed_postos=seed_postos, default_city=default_city, filter_seed_city=filter_seed_city
    )

    all_merged = list(live_postos)
    for sp in seed_postos:
        if sp.get('id') in matched_ids:
            continue
        if filter_seed_city:
            if sp.get('municipio', '').lower() != filter_seed_city.lower():
                continue
        elif haversine_km(lat, lng, sp['lat'], sp['lng']) > (radius_m / 1000.0):
            continue
        all_merged.append(sp)

    # Prioriza postos com auditoria oficial ANP e data de fiscalização antes de pinos genéricos do OSM
    all_merged.sort(
        key=lambda p: (
            1 if p.get("auditoria_oficial") else 0,
            1 if p.get("ultima_fiscalizacao_geral") else 0,
            0 if str(p.get("nome_fantasia", "")).startswith("Posto de Combustível #") else 1,
            p.get("score_nota_real") if isinstance(p.get("score_nota_real"), (int, float)) else -1.0,
        ),
        reverse=True,
    )

    return all_merged, overpass_error


def get_postos_for_municipio(municipio, seed_postos):
    """Retorna postos do município combinando base oficial e Overpass API (com cache TTL)."""
    key = (municipio or "").strip().lower()
    cfg = MUNICIPIO_CENTERS.get(key)
    if not cfg:
        filtered = [p for p in seed_postos if p.get('municipio', '').lower() == key]
        return filtered, "seed_only", None

    now = time.time()
    cached = MUNICIPIO_OVERPASS_CACHE.get(cfg["nome"])
    if cached and (now - cached["ts"]) < MUNICIPIO_CACHE_TTL_SEC:
        print(f"{PFX}[TRACE] cache HIT para município {cfg['nome']} ({len(cached['data'])} postos)")
        return list(cached["data"]), "overpass_municipio_cache+seed", None

    merged, overpass_error = merge_overpass_with_seed(
        cfg["lat"],
        cfg["lng"],
        cfg["radius_m"],
        seed_postos,
        default_city=cfg["nome"],
        filter_seed_city=cfg["nome"],
    )

    if not overpass_error and len(merged) > 0:
        MUNICIPIO_OVERPASS_CACHE[cfg["nome"]] = {"ts": now, "data": merged}

    return merged, "overpass_municipio+seed", overpass_error

class PostoNotaRealHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PUBLIC_DIR, **kwargs)

    def get_client_ip(self):
        return self.headers.get("X-Forwarded-For", self.client_address[0])

    def send_json_resp(self, data, status=200):
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
        self.end_headers()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        ip = self.get_client_ip()
        now = time.time()

        if path == '/api/auth/login':
            attempt = BRUTE_FORCE_MAP.get(ip, {"failed_count": 0, "locked_until": 0})
            if attempt["locked_until"] > now:
                remaining_min = int((attempt["locked_until"] - now) / 60) + 1
                self.send_json_resp({
                    "success": False,
                    "error": f"[BLOQUEIO DE SEGURANÇA] IP bloqueado por força bruta. Tente novamente em {remaining_min} minuto(s)."
                }, status=429)
                return

            content_length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(content_length).decode("utf-8")
            try:
                data = json.loads(body)
                user = str(data.get("username", "")).strip().lower()
                password = str(data.get("password", "")).strip()

                expected_user = os.environ.get("APP_USER", "luma").strip().lower()
                expected_pass = os.environ.get("APP_PASS", "123").strip()

                if user == expected_user and password == expected_pass:
                    BRUTE_FORCE_MAP.pop(ip, None)
                    token = generate_jwt_token(user)
                    print(f"{PFX}[AUTH SUCCESS] Usuário {user} autenticado no Posto Nota Real! Token válido por 10 min.")
                    self.send_json_resp({
                        "success": True,
                        "token": token,
                        "expires_in_seconds": TOKEN_EXPIRATION_SEC,
                        "user": user
                    })
                else:
                    attempt["failed_count"] += 1
                    if attempt["failed_count"] >= MAX_FAILED_ATTEMPTS:
                        attempt["locked_until"] = now + LOCKOUT_DURATION_SEC
                        BRUTE_FORCE_MAP[ip] = attempt
                        print(f"{PFX}[BRUTE FORCE] IP {ip} atingiu {MAX_FAILED_ATTEMPTS} falhas de login. Bloqueado por 15 min!")
                        self.send_json_resp({
                            "success": False,
                            "error": f"[BLOQUEIO POR FORÇA BRUTA] Atingido o limite de {MAX_FAILED_ATTEMPTS} falhas. Bloqueado por 15 minutos."
                        }, status=429)
                    else:
                        BRUTE_FORCE_MAP[ip] = attempt
                        rem = MAX_FAILED_ATTEMPTS - attempt["failed_count"]
                        self.send_json_resp({
                            "success": False,
                            "error": f"Usuário ou senha incorretos. Você tem mais {rem} tentativa(s) antes do bloqueio."
                        }, status=401)
            except Exception as e:
                self.send_json_resp({"error": "Payload JSON inválido"}, status=400)
            return

        self.send_json_resp({"error": "Endpoint não encontrado"}, status=404)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        params = urllib.parse.parse_qs(parsed.query)

        def send_json(data, status=200):
            self.send_json_resp(data, status=status)

        if path == '/api/auth/verify':
            auth_header = self.headers.get("Authorization", "")
            token = auth_header.replace("Bearer ", "").strip() if "Bearer " in auth_header else ""
            decoded = verify_jwt_token(token)
            if decoded:
                remaining_sec = decoded.get("exp", 0) - int(time.time())
                self.send_json_resp({"valid": True, "user": decoded.get("user"), "expires_in_sec": remaining_sec})
            else:
                self.send_json_resp({"valid": False, "error": "Token de acesso expirado ou inválido."}, status=401)
            return

        if path == '/api/health':
            send_json({
                "status": "UP",
                "app": "Posto Nota Real PE",
                "engine": "Python Native + Overpass Engine",
                "uf": "Pernambuco"
            })
            return

        if path == '/api/stats':
            data = load_dataset()
            total = len(data)
            autorizados = len([p for p in data if p.get('status_anp') == 'AUTORIZADO'])
            interditados = len([p for p in data if p.get('status_anp') in ('INTERDITADO', 'AUTUADO')])
            scores = [p['score_nota_real'] for p in data if isinstance(p.get('score_nota_real'), (int, float))]
            media_score = round(sum(scores) / (len(scores) or 1), 1)

            send_json({
                "success": True,
                "stats": {
                    "total_postos": total,
                    "autorizados_anp": autorizados,
                    "interditados_anp": interditados,
                    "media_score_estado": media_score,
                    "municipios_cobertos": list(set([p.get('municipio') for p in data if p.get('municipio')]))
                }
            })
            return

        # Endpoint API de Postos Próximos por GPS (/api/postos/nearby)
        if path == '/api/postos/nearby':
            lat_str = params.get('lat', [None])[0]
            lng_str = params.get('lng', [None])[0]
            radius_str = params.get('radius', ['5000'])[0]

            if not lat_str or not lng_str:
                send_json({"success": False, "error": "Parâmetros lat e lng são obrigatórios"}, status=400)
                return

            try:
                lat = float(lat_str)
                lng = float(lng_str)
                radius = int(radius_str)
            except ValueError:
                send_json({"success": False, "error": "Coordenadas inválidas"}, status=400)
                return

            seed_postos = load_dataset()
            all_merged, overpass_error = merge_overpass_with_seed(
                lat, lng, radius, seed_postos=seed_postos
            )

            # Calcular distâncias de cada posto até a coordenada solicitada
            for p in all_merged:
                p['distancia_km'] = round(haversine_km(lat, lng, p['lat'], p['lng']), 2)

            all_merged.sort(key=lambda x: x['distancia_km'])

            send_json({
                "success": True,
                "count": len(all_merged),
                "source": "overpass_nwr+seed",
                "overpass_warning": overpass_error,
                "center": {"lat": lat, "lng": lng, "radius_m": radius},
                "data": all_merged
            })
            return

        if path == '/api/postos':
            seed_postos = load_dataset()

            municipio = params.get('municipio', [None])[0]
            bandeira = params.get('bandeira', [None])[0]
            min_score = params.get('minScore', [None])[0]
            include_osm = params.get('includeOsm', ['true'])[0].lower() != 'false'

            source = "seed_only"
            overpass_error = None
            if municipio and municipio != 'TODOS' and include_osm:
                data, source, overpass_error = get_postos_for_municipio(municipio, seed_postos)
            else:
                data = list(seed_postos)
                if municipio and municipio != 'TODOS':
                    data = [p for p in data if p.get('municipio', '').lower() == municipio.lower()]

            if bandeira and bandeira != 'TODAS':
                data = [p for p in data if bandeira.lower() in p.get('bandeira', '').lower()]

            if min_score:
                try:
                    val = float(min_score)
                    if min_score == '0.1':
                        data = [
                            p for p in data
                            if isinstance(p.get('score_nota_real'), (int, float)) and p['score_nota_real'] < 6.0
                        ]
                    elif val > 0:
                        data = [
                            p for p in data
                            if isinstance(p.get('score_nota_real'), (int, float)) and p['score_nota_real'] >= val
                        ]
                except ValueError:
                    pass

            send_json({
                "success": True,
                "count": len(data),
                "source": source,
                "overpass_warning": overpass_error,
                "data": data
            })
            return

        if path.startswith('/api/postos/') and path.endswith('/google-reviews'):
            posto_id = path[len('/api/postos/'):-len('/google-reviews')].strip('/')
            data = load_dataset()
            posto = next((p for p in data if p.get('id') == posto_id), None)
            if not posto:
                posto = {
                    "id": posto_id,
                    "nome_fantasia": params.get('name', ['Posto de Combustível'])[0],
                    "endereco": params.get('address', [''])[0],
                    "municipio": params.get('municipio', ['Recife'])[0],
                    "lat": params.get('lat', [None])[0],
                    "lng": params.get('lng', [None])[0],
                }

            api_key = get_google_places_api_key()
            if not api_key:
                send_json({
                    "success": False,
                    "configured": False,
                    "error": "GOOGLE_PLACES_API_KEY não configurada em f:\\workspace\\posto-nota-real\\.env"
                })
                return

            force = params.get('refresh', ['0'])[0] == '1'
            g_data, err = gmaps_scraper.fetch_google_place_reviews(posto, api_key, force_refresh=force)
            if err:
                send_json({"success": False, "configured": True, "error": err})
                return

            # Invalida cache em memória do dataset para refletir imediatamente nas listagens
            _DATASET_CACHE["data"] = None
            MUNICIPIO_OVERPASS_CACHE.clear()
            send_json({"success": True, "configured": True, "google_maps": g_data})
            return

        if path.startswith('/api/postos/'):
            posto_id = path.replace('/api/postos/', '')
            data = load_dataset()
            posto = next((p for p in data if p.get('id') == posto_id), None)
            if not posto:
                send_json({"success": False, "error": "Posto nao encontrado"}, status=404)
            else:
                send_json({"success": True, "data": posto})
            return

        super().do_GET()

def run():
    print(f"\n⛽ [POSTO NOTA REAL PERNAMBUCO - PYTHON SERVER + OVERPASS LIVE ENGINE] Rodando na porta {PORT}")
    print(f"🌐 Acesse no navegador: http://localhost:{PORT}")
    print(f"📍 Endpoint GPS Próximos: http://localhost:{PORT}/api/postos/nearby?lat=-8.04756&lng=-34.89623&radius=5000\n")

    with socketserver.TCPServer(("", PORT), PostoNotaRealHandler) as httpd:
        httpd.serve_forever()

if __name__ == "__main__":
    run()
