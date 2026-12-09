"""
ODIN PLATFORM - POSTO NOTA REAL (PERNAMBUCO)
Pipeline ETL Oficial: Dados Abertos ANP (Cadastro Revendedores + Fiscalizações SFI 2019+)
+ Geocodificação por CEP (AwesomeAPI) + Alinhamento Espacial com OpenStreetMap.
"""

from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
import csv
from datetime import datetime, timedelta
import json
import math
import os
import re
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

PFX = "** [ANPIngestionService] * "

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
RAW_DIR = os.path.join(BASE_DIR, "raw")
SEED_PATH = os.path.join(BASE_DIR, "seed_dataset.json")
OSM_SNAPSHOT_PATH = os.path.join(BASE_DIR, "osm_pe_snapshot.json")
OUTPUT_PATH = os.path.join(BASE_DIR, "anp_pe_postos.json")
CEP_CACHE_PATH = os.path.join(RAW_DIR, "cep_geo_cache.json")

ANP_REVENDEDORES_URL = (
    "https://www.gov.br/anp/pt-br/centrais-de-conteudo/dados-abertos/arquivos/"
    "arquivos-dados-cadastrais-dos-revendedores-varejistas-de-combustiveis-automotivos/"
    "dados-cadastrais-revendedores-varejistas-combustiveis-automoveis.csv"
)
ANP_FISC_2019_URL = (
    "https://www.gov.br/anp/pt-br/centrais-de-conteudo/paineis-dinamicos-da-anp/"
    "arquivos-dados-brutos-do-painel-dinamico-da-fiscalizacao-do-abastecimento-da-sfi/"
    "dados-fisc-a-partir-2019.xlsx"
)

TARGET_MUNICIPIOS = {
    "RECIFE": "Recife",
    "OLINDA": "Olinda",
    "JABOATAO DOS GUARARAPES": "Jaboatão dos Guararapes",
    "CARUARU": "Caruaru",
    "PETROLINA": "Petrolina",
    "CAMARAGIBE": "Camaragibe",
    "PAULISTA": "Paulista",
}

MUNICIPIO_FALLBACK_CENTERS = {
    "Recife": (-8.04756, -34.89623),
    "Olinda": (-8.0089, -34.8553),
    "Jaboatão dos Guararapes": (-8.1400, -34.9600),
    "Caruaru": (-8.2833, -35.9761),
    "Petrolina": (-9.3891, -40.5030),
    "Camaragibe": (-8.0235, -34.9782),
    "Paulista": (-7.9408, -34.8731),
}

BRAND_LABELS = {
    "RAIZEN": "Shell (Raízen)",
    "VIBRA": "Vibra / Petrobras BR",
    "IPIRANGA": "Ipiranga",
    "BANDEIRA BRANCA": "Bandeira Branca",
}


def norm_text(value: str) -> str:
    cleaned = unicodedata.normalize("NFKD", (value or "").upper()).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"\s+", " ", cleaned).strip()


def clean_digits(value: str) -> str:
    return re.sub(r"\D", "", value or "")


def format_cnpj(digits: str) -> str:
    d = clean_digits(digits)
    if len(d) != 14:
        return digits or "N/I"
    return f"{d[:2]}.{d[2:5]}.{d[5:8]}/{d[8:12]}-{d[12:]}"


def format_cep(digits: str) -> str:
    d = clean_digits(digits)
    if len(d) == 8:
        return f"{d[:5]}-{d[5:]}"
    return digits or "N/I"


def format_brand(raw_brand: str) -> str:
    upper = norm_text(raw_brand)
    if upper in BRAND_LABELS:
        return BRAND_LABELS[upper]
    return (raw_brand or "Bandeira Branca").strip().title()


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _col_idx(cell_ref: str) -> int:
    m = re.match(r"([A-Z]+)", cell_ref or "")
    if not m:
        return -1
    idx = 0
    for ch in m.group(1):
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def _excel_serial_to_iso(val: str) -> str | None:
    try:
        return (datetime(1899, 12, 30) + timedelta(days=float(val))).strftime("%Y-%m-%d")
    except Exception:
        return None


def download_official_files(force_refresh: bool = False) -> tuple[str, str]:
    os.makedirs(RAW_DIR, exist_ok=True)
    csv_path = os.path.join(RAW_DIR, "revendedores.csv")
    xlsx_path = os.path.join(RAW_DIR, "fisc_2019.xlsx")

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
        "Accept": "*/*",
        "Referer": "https://www.gov.br/anp/pt-br/centrais-de-conteudo/dados-abertos",
    }

    for url, dest in ((ANP_REVENDEDORES_URL, csv_path), (ANP_FISC_2019_URL, xlsx_path)):
        if not force_refresh and os.path.exists(dest) and os.path.getsize(dest) > 100_000:
            continue
        print(f"{PFX}[TRACE] baixando base oficial ANP -> {os.path.basename(dest)}...")
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=90) as resp, open(dest, "wb") as out:
            while True:
                buf = resp.read(65536)
                if not buf:
                    break
                out.write(buf)
        print(f"{PFX}[TRACE] salvo {dest} ({os.path.getsize(dest)} bytes)")

    return csv_path, xlsx_path


def parse_pe_inspections(xlsx_path: str) -> dict[str, list[dict]]:
    """Extrai o histórico real de fiscalizações (SFI/ANP) de postos em PE agrupado por CNPJ."""
    print(f"{PFX}[TRACE] lendo histórico SFI/ANP em {xlsx_path}...")
    fisc_by_cnpj: dict[str, list[dict]] = defaultdict(list)
    ns = {"x": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}

    with zipfile.ZipFile(xlsx_path, "r") as z:
        shared: list[str] = []
        if "xl/sharedStrings.xml" in z.namelist():
            with z.open("xl/sharedStrings.xml") as f:
                for _, elem in ET.iterparse(f, events=("end",)):
                    if elem.tag.endswith("si"):
                        shared.append("".join(elem.itertext()))
                        elem.clear()

        sheet_name = sorted(n for n in z.namelist() if n.startswith("xl/worksheets/sheet"))[0]
        first_row = True
        with z.open(sheet_name) as f:
            for _, elem in ET.iterparse(f, events=("end",)):
                if not elem.tag.endswith("row"):
                    continue
                if first_row:
                    first_row = False
                    elem.clear()
                    continue

                rv: dict[int, str] = {}
                for c in elem:
                    ci = _col_idx(c.attrib.get("r", ""))
                    v_el = c.find("x:v", ns)
                    val = v_el.text if v_el is not None else ""
                    if c.attrib.get("t") == "s" and val.isdigit():
                        val = shared[int(val)]
                    rv[ci] = val

                if (rv.get(0) or "").strip().upper() == "PE" and "revenda" in (rv.get(6) or "").lower():
                    cnpj = clean_digits(rv.get(4, ""))
                    dt = _excel_serial_to_iso(rv.get(7, ""))
                    if cnpj and dt:
                        fisc_by_cnpj[cnpj].append({
                            "data": dt,
                            "documento": (rv.get(8) or "").strip(),
                            "procedimento": (rv.get(9) or "").strip(),
                            "resultado": (rv.get(10) or "").strip(),
                        })
                elem.clear()

    print(f"{PFX}[TRACE] CNPJs únicos de PE com fiscalizações ANP: {len(fisc_by_cnpj)}")
    return fisc_by_cnpj


def summarize_inspections(records: list[dict], reference_date: datetime | None = None) -> dict:
    """Consolida última fiscalização, autuações recentes (24m) e score ANP transparente."""
    if not records:
        return {
            "ultima_fiscalizacao": None,
            "autuacoes_24m": 0,
            "interdicoes_qualidade": False,
            "status_combustivel": "Autorizado na ANP (sem DF SFI registrado desde 2019)",
            "status_anp": "AUTORIZADO",
            "score_nota_real": 8.6,
            "nota_anp_estimada": 4.5,
            "classificacao": "CONFIAVEL_EXCELENTE",
            "total_fiscalizacoes": 0,
        }

    ref_dt = reference_date or datetime.now()
    cutoff_iso = (ref_dt - timedelta(days=730)).strftime("%Y-%m-%d")

    sorted_recs = sorted(records, key=lambda r: r["data"], reverse=True)
    latest_date = sorted_recs[0]["data"]
    latest_same_day = [r for r in sorted_recs if r["data"] == latest_date]

    recent_recs = [r for r in sorted_recs if r["data"] >= cutoff_iso]
    infractions_24m = [
        r for r in recent_recs
        if "INFRA" in norm_text(r["procedimento"]) or "INTERDI" in norm_text(r["procedimento"])
    ]
    interdicao_flag = any(
        "INTERDI" in norm_text(r["procedimento"]) or "REPROVADA" in norm_text(r["resultado"]) or "ADULTER" in norm_text(r["resultado"])
        for r in infractions_24m
    )

    latest_results = "; ".join(
        dict.fromkeys(
            f"{r['procedimento']}: {r['resultado']}" if r["resultado"] else r["procedimento"]
            for r in latest_same_day
        )
    )

    score = 9.6
    status_anp = "AUTORIZADO"
    if interdicao_flag:
        score = max(1.5, 4.5 - 0.8 * len(infractions_24m))
        status_anp = "INTERDITADO" if any("INTERDI" in norm_text(r["procedimento"]) for r in infractions_24m) else "AUTUADO"
    elif len(infractions_24m) > 0:
        score = max(4.2, 8.8 - 1.6 * len(infractions_24m))
        status_anp = "AUTUADO"

    score = round(min(10.0, max(0.0, score)), 1)
    nota_anp = round(score / 2.0, 1)

    if status_anp == "INTERDITADO" or score < 6.0:
        classificacao = "RISCO_INTERDITADO"
    elif score < 8.5:
        classificacao = "REGULAR_ATENCAO"
    else:
        classificacao = "CONFIAVEL_EXCELENTE"

    return {
        "ultima_fiscalizacao": latest_date,
        "autuacoes_24m": len(infractions_24m),
        "interdicoes_qualidade": interdicao_flag,
        "status_combustivel": latest_results or "Sem Registro de Ocorrência",
        "status_anp": status_anp,
        "score_nota_real": score,
        "nota_anp_estimada": nota_anp,
        "classificacao": classificacao,
        "total_fiscalizacoes": len(records),
    }


def _fetch_cep_coords(cep: str) -> tuple[str, tuple[float, float] | None]:
    url = f"https://cep.awesomeapi.com.br/json/{cep}"
    for attempt in range(2):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "PostoNotaRealPE/1.2"})
            with urllib.request.urlopen(req, timeout=4) as r:
                d = json.loads(r.read().decode("utf-8"))
                lat, lng = d.get("lat"), d.get("lng")
                if lat and lng:
                    return cep, (float(lat), float(lng))
                return cep, None
        except urllib.error.HTTPError as e:
            if e.code in (400, 404):
                return cep, None
            if attempt == 0:
                time.sleep(0.4)
        except Exception:
            if attempt == 0:
                time.sleep(0.25)
    return cep, None


def geocode_ceps(ceps: list[str]) -> dict[str, list[float]]:
    cache: dict[str, list[float]] = {}
    if os.path.exists(CEP_CACHE_PATH):
        try:
            with open(CEP_CACHE_PATH, "r", encoding="utf-8") as f:
                cache = json.load(f)
        except Exception:
            cache = {}

    missing = [c for c in ceps if c and c not in cache]
    if missing:
        print(f"{PFX}[TRACE] geocodificando {len(missing)} CEPs inéditos via AwesomeAPI...")
        os.makedirs(RAW_DIR, exist_ok=True)
        done_count = 0
        with ThreadPoolExecutor(max_workers=8) as pool:
            futures = [pool.submit(_fetch_cep_coords, cep) for cep in missing]
            for fut in as_completed(futures):
                cep, coords = fut.result()
                done_count += 1
                if coords:
                    cache[cep] = [coords[0], coords[1]]
                if done_count % 50 == 0:
                    with open(CEP_CACHE_PATH, "w", encoding="utf-8") as f:
                        json.dump(cache, f, ensure_ascii=False)
                    print(f"{PFX}[TRACE] progresso CEPs: {done_count}/{len(missing)} (geocodificados: {len(cache)})")
        with open(CEP_CACHE_PATH, "w", encoding="utf-8") as f:
            json.dump(cache, f, ensure_ascii=False)
        print(f"{PFX}[TRACE] cache de CEPs atualizado: {len(cache)} CEPs geolocalizados.")
    return cache


def _load_seed_by_cnpj() -> tuple[dict[str, dict], list[dict]]:
    if not os.path.exists(SEED_PATH):
        return {}, []
    with open(SEED_PATH, "r", encoding="utf-8") as f:
        seed = json.load(f)
    by_cnpj = {clean_digits(p.get("cnpj", "")): p for p in seed if clean_digits(p.get("cnpj", ""))}
    return by_cnpj, seed


def _load_osm_points() -> list[dict]:
    if not os.path.exists(OSM_SNAPSHOT_PATH):
        return []
    with open(OSM_SNAPSHOT_PATH, "r", encoding="utf-8") as f:
        els = json.load(f).get("elements", [])
    pts = []
    for el in els:
        lat = el.get("lat") or (el.get("center") or {}).get("lat")
        lng = el.get("lon") or (el.get("center") or {}).get("lon")
        if lat is None or lng is None:
            continue
        tags = el.get("tags") or {}
        pts.append({
            "osm_id": f"{el.get('type', 'node')}-{el['id']}",
            "lat": float(lat),
            "lng": float(lng),
            "name": tags.get("name") or tags.get("operator") or "",
            "brand": tags.get("brand") or tags.get("operator") or "",
            "postcode": clean_digits(tags.get("addr:postcode", "")),
        })
    return pts


def run_ingestion(force_refresh: bool = False) -> list[dict]:
    csv_path, xlsx_path = download_official_files(force_refresh=force_refresh)
    fisc_by_cnpj = parse_pe_inspections(xlsx_path)
    seed_by_cnpj, _ = _load_seed_by_cnpj()
    osm_points = _load_osm_points()

    rows_pe = []
    with open(csv_path, "r", encoding="utf-8-sig", errors="replace") as f:
        for row in csv.DictReader(f, delimiter=";"):
            if (row.get("UF") or "").strip().upper() != "PE":
                continue
            mun_key = norm_text(row.get("MUNICIPIO", ""))
            if mun_key in TARGET_MUNICIPIOS:
                rows_pe.append((TARGET_MUNICIPIOS[mun_key], row))

    ceps = sorted({clean_digits(r.get("CEP", "")) for _, r in rows_pe if clean_digits(r.get("CEP", ""))})
    cep_cache = geocode_ceps(ceps)

    used_osm_ids: set[str] = set()
    dataset: list[dict] = []

    for idx, (municipio_label, row) in enumerate(rows_pe):
        cnpj_digits = clean_digits(row.get("CNPJ", ""))
        cep_digits = clean_digits(row.get("CEP", ""))
        razao = (row.get("RAZAOSOCIAL") or "").strip()
        bandeira = format_brand(row.get("BANDEIRA", ""))
        endereco = re.sub(r"\s+", " ", (row.get("ENDERECO") or "").strip())
        bairro = (row.get("BAIRRO") or municipio_label).strip().title()

        coords = cep_cache.get(cep_digits)
        lat = coords[0] if coords else None
        lng = coords[1] if coords else None

        # Refina lat/lng se houver pino OSM muito próximo (< 180m) ou mesmo CEP
        matched_osm = None
        if lat is not None and lng is not None:
            best_d = 0.18
            for op in osm_points:
                if op["osm_id"] in used_osm_ids:
                    continue
                d = haversine_km(lat, lng, op["lat"], op["lng"])
                if d < best_d:
                    best_d = d
                    matched_osm = op
            if matched_osm:
                used_osm_ids.add(matched_osm["osm_id"])
                lat, lng = matched_osm["lat"], matched_osm["lng"]
        else:
            # Pequeno offset determinístico no centro do município apenas quando CEP não geocodificou
            base_lat, base_lng = MUNICIPIO_FALLBACK_CENTERS.get(municipio_label, (-8.04756, -34.89623))
            angle = (idx % 12) * (math.pi / 6)
            lat = round(base_lat + 0.003 * math.sin(angle), 6)
            lng = round(base_lng + 0.003 * math.cos(angle), 6)

        insp = summarize_inspections(fisc_by_cnpj.get(cnpj_digits, []))
        seed_match = seed_by_cnpj.get(cnpj_digits)

        nome_fantasia = (
            (seed_match or {}).get("nome_fantasia")
            or (matched_osm["name"] if matched_osm and matched_osm["name"] else None)
            or razao.title()
        )

        record = {
            "id": (seed_match or {}).get("id") or f"anp-{cnpj_digits}",
            "cnpj": format_cnpj(cnpj_digits),
            "razao_social": razao,
            "nome_fantasia": nome_fantasia,
            "bandeira": bandeira,
            "endereco": endereco,
            "bairro": bairro,
            "municipio": municipio_label,
            "uf": "PE",
            "cep": format_cep(cep_digits),
            "lat": round(lat, 6),
            "lng": round(lng, 6),
            "auditoria_oficial": True,
            "status_anp": (seed_match or {}).get("status_anp") if seed_match and seed_match.get("status_anp") == "INTERDITADO" else insp["status_anp"],
            "licenca_anp_numero": (row.get("AUTORIZACAO") or f"SIMP-{row.get('CODIGOISIMP', '')}").strip(),
            "nota_anp_estimada": insp["nota_anp_estimada"],
            "historico_anp": {
                "autuacoes_24m": insp["autuacoes_24m"],
                "interdicoes_qualidade": insp["interdicoes_qualidade"],
                "ultima_fiscalizacao": insp["ultima_fiscalizacao"],
                "status_combustivel": insp["status_combustivel"],
                "total_fiscalizacoes_sfi": insp["total_fiscalizacoes"],
            },
            "fiscalizacao_ipem": (seed_match or {}).get("fiscalizacao_ipem") or {
                "bombas_testadas": None,
                "bombas_aprovadas": None,
                "bombas_lacradas_erro": None,
                "ultima_afericao": None,
                "status_metrologico": "Aferição IPEM-PE ainda não vinculada (dados base ANP)",
            },
            "sefaz_pe": (seed_match or {}).get("sefaz_pe") or {
                "inscricao_estadual": f"SIMP {row.get('CODIGOISIMP', 'N/I')}",
                "status_ie": "Cadastro ANP Ativo",
            },
            "google_maps": (seed_match or {}).get("google_maps") or {
                "rating": None,
                "user_ratings_total": 0,
                "reviews_sentiment": "NAO_COLETADO",
                "alertas_comunidade": [],
            },
            "score_nota_real": (seed_match or {}).get("score_nota_real") if seed_match else insp["score_nota_real"],
            "classificacao": (seed_match or {}).get("classificacao") if seed_match else insp["classificacao"],
        }
        dataset.append(record)

    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(dataset, f, ensure_ascii=False, indent=2)

    recife_total = sum(1 for d in dataset if d["municipio"] == "Recife")
    recife_insp = sum(1 for d in dataset if d["municipio"] == "Recife" and d["historico_anp"]["ultima_fiscalizacao"])
    print(f"{PFX}[TRACE] Dataset oficial salvo em {OUTPUT_PATH}: {len(dataset)} postos (Recife: {recife_total}, com data ANP: {recife_insp})")
    return dataset


def load_anp_data():
    if os.path.exists(OUTPUT_PATH):
        with open(OUTPUT_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    if os.path.exists(SEED_PATH):
        with open(SEED_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    return []


def filter_by_municipio(data, municipio):
    return [p for p in data if p.get("municipio", "").lower() == (municipio or "").lower()]


if __name__ == "__main__":
    run_ingestion()
