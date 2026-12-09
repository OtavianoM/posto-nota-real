import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "data"))

import server  # noqa: E402
import anp_ingestion  # noqa: E402
import gmaps_scraper  # noqa: E402


class TestPostoNotaRealServer(unittest.TestCase):
    def test_enrich_inspection_metadata_prefers_latest_date_between_anp_and_ipem(self):
        posto = {
            "id": "posto-test-1",
            "historico_anp": {"ultima_fiscalizacao": "2026-07-15"},
            "fiscalizacao_ipem": {"ultima_afericao": "2026-08-02"},
        }
        enriched = server.enrich_inspection_metadata(posto)
        self.assertEqual(enriched["ultima_fiscalizacao_geral"], "2026-08-02")
        self.assertEqual(enriched["ultima_fiscalizacao_orgao"], "IPEM-PE")
        self.assertTrue(enriched["auditoria_oficial"])

    def test_enrich_inspection_metadata_handles_missing_dates_without_fabricating(self):
        posto = {
            "id": "osm-way-999",
            "historico_anp": {"ultima_fiscalizacao": None},
            "fiscalizacao_ipem": {"ultima_afericao": None},
        }
        enriched = server.enrich_inspection_metadata(posto)
        self.assertIsNone(enriched["ultima_fiscalizacao_geral"])
        self.assertIsNone(enriched["ultima_fiscalizacao_orgao"])
        self.assertFalse(enriched["auditoria_oficial"])

    def test_parse_overpass_elements_supports_way_center_and_enriches_seed_without_fake_dates(self):
        seed_postos = [
            {
                "id": "posto-pe-004",
                "cnpj": "77.888.999/0001-44",
                "razao_social": "AUTO POSTO CAXANGA",
                "nome_fantasia": "Posto Caxangá Economico",
                "bandeira": "Branca",
                "endereco": "Av. Caxangá, 2800",
                "bairro": "Caxangá",
                "municipio": "Recife",
                "uf": "PE",
                "lat": -8.04231,
                "lng": -34.93510,
                "status_anp": "INTERDITADO",
                "historico_anp": {"ultima_fiscalizacao": "2026-09-01"},
                "fiscalizacao_ipem": {"ultima_afericao": "2026-08-20"},
                "score_nota_real": 1.2,
            }
        ]
        elements = [
            {
                "type": "way",
                "id": 123456,
                "center": {"lat": -8.017253, "lon": -34.9428546},
                "tags": {"name": "Posto Caxangá Dois Irmãos", "brand": "Shell"},
            },
            {
                "type": "node",
                "id": 789012,
                "lat": -8.04235,
                "lon": -34.93512,
                "tags": {"name": "Posto OSM Próximo ao Seed"},
            },
        ]

        postos, matched_ids = server.parse_overpass_elements(elements, seed_postos)
        self.assertEqual(len(postos), 2)
        self.assertIn("posto-pe-004", matched_ids)

        way_posto = postos[0]
        self.assertEqual(way_posto["id"], "osm-way-123456")
        self.assertEqual(way_posto["status_anp"], "NAO_AUDITADO")
        self.assertIsNone(way_posto["ultima_fiscalizacao_geral"])
        self.assertIsNone(way_posto["score_nota_real"])

        matched_posto = postos[1]
        self.assertEqual(matched_posto["id"], "posto-pe-004")
        self.assertEqual(matched_posto["ultima_fiscalizacao_geral"], "2026-09-01")
        self.assertEqual(matched_posto["ultima_fiscalizacao_orgao"], "ANP")

    def test_get_postos_for_municipio_uses_cache_and_falls_back_to_seed_on_overpass_error(self):
        seed_postos = server.load_dataset()
        server.MUNICIPIO_OVERPASS_CACHE.clear()

        original_fetch = server.fetch_overpass_nearby
        calls = {"count": 0}

        def fake_success(lat, lng, radius_m=5000, seed_postos=None, default_city="Pernambuco", filter_seed_city=None):
            calls["count"] += 1
            osm_only = {
                "id": "osm-node-test-recife",
                "nome_fantasia": "Posto Extra Recife OSM",
                "bandeira": "Shell",
                "municipio": default_city,
                "status_anp": "NAO_AUDITADO",
                "lat": lat,
                "lng": lng,
                "score_nota_real": None,
            }
            return [osm_only], set(), None

        try:
            server.fetch_overpass_nearby = fake_success
            first_data, first_src, first_err = server.get_postos_for_municipio("Recife", seed_postos)
            self.assertEqual(first_src, "overpass_municipio+seed")
            self.assertIsNone(first_err)
            self.assertEqual(calls["count"], 1)
            self.assertTrue(any(p["id"] == "osm-node-test-recife" for p in first_data))
            self.assertEqual(sum(1 for p in first_data if p.get("municipio") == "Recife"), len(first_data))

            # Second call should hit cache without calling fetch_overpass_nearby again
            second_data, second_src, _ = server.get_postos_for_municipio("Recife", seed_postos)
            self.assertEqual(second_src, "overpass_municipio_cache+seed")
            self.assertEqual(calls["count"], 1)
            self.assertEqual(len(second_data), len(first_data))

            # Verify fallback to seed when Overpass fails and cache is empty
            server.MUNICIPIO_OVERPASS_CACHE.clear()
            server.fetch_overpass_nearby = lambda *args, **kwargs: ([], set(), "timeout")
            fb_data, fb_src, fb_err = server.get_postos_for_municipio("Recife", seed_postos)
            self.assertEqual(fb_err, "timeout")
            self.assertEqual(fb_src, "overpass_municipio+seed")
            self.assertGreaterEqual(len(fb_data), 11)
        finally:
            server.fetch_overpass_nearby = original_fetch
            server.MUNICIPIO_OVERPASS_CACHE.clear()

    def test_anp_summarize_inspections_detects_clean_and_infractions(self):
        from datetime import datetime
        ref = datetime(2026, 12, 2)
        clean_summary = anp_ingestion.summarize_inspections([
            {"data": "2026-08-19", "procedimento": "Boletim de Fiscalização", "resultado": "Sem Registro de Ocorrência"}
        ], reference_date=ref)
        self.assertEqual(clean_summary["ultima_fiscalizacao"], "2026-08-19")
        self.assertEqual(clean_summary["autuacoes_24m"], 0)
        self.assertEqual(clean_summary["status_anp"], "AUTORIZADO")
        self.assertGreaterEqual(clean_summary["score_nota_real"], 9.0)

        infraction_summary = anp_ingestion.summarize_inspections([
            {"data": "2026-10-30", "procedimento": "Auto de Infração", "resultado": "Amostra Prova de Gasolina Reprovada"}
        ], reference_date=ref)
        self.assertEqual(infraction_summary["ultima_fiscalizacao"], "2026-10-30")
        self.assertEqual(infraction_summary["autuacoes_24m"], 1)
        self.assertTrue(infraction_summary["interdicoes_qualidade"])
        self.assertLess(infraction_summary["score_nota_real"], 6.0)

    def test_snapshot_pe_covers_recife_and_caxanga_iputinga_area(self):
        seed_postos = server.load_dataset()
        server._OSM_SNAPSHOT_ELEMENTS_CACHE = None
        server.MUNICIPIO_OVERPASS_CACHE.clear()

        recife_postos, src, err = server.get_postos_for_municipio("Recife", seed_postos)
        self.assertIsNone(err)
        self.assertGreater(len(recife_postos), 100)

        nearby, nearby_err = server.merge_overpass_with_seed(-8.017253, -34.9428546, 3000, seed_postos)
        self.assertIsNone(nearby_err)
        self.assertGreater(len(nearby), 5)

    def test_google_places_reviews_parses_rating_and_runs_nlp_alerts(self):
        import io
        import json
        import tempfile

        fake_response = {
            "places": [
                {
                    "id": "ChIJ_test_123",
                    "displayName": {"text": "Posto Teste Recife"},
                    "rating": 4.3,
                    "userRatingCount": 142,
                    "reviews": [
                        {
                            "authorAttribution": {"displayName": "João"},
                            "rating": 2,
                            "text": {"text": "Cuidado, suspeita de gasolina batizada e bomba baixa."},
                        }
                    ],
                }
            ]
        }

        class FakeHTTPResponse(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *args):
                self.close()

        orig_cache = gmaps_scraper.GMAPS_CACHE_PATH
        orig_urlopen = gmaps_scraper.urllib.request.urlopen
        with tempfile.TemporaryDirectory() as tmpdir:
            gmaps_scraper.GMAPS_CACHE_PATH = os.path.join(tmpdir, "google_cache.json")
            gmaps_scraper.urllib.request.urlopen = lambda req, timeout=12: FakeHTTPResponse(
                json.dumps(fake_response).encode("utf-8")
            )
            try:
                res, err = gmaps_scraper.fetch_google_place_reviews(
                    {"id": "anp-unit-test", "nome_fantasia": "Posto Teste", "lat": -8.04, "lng": -34.90},
                    api_key="fake-test-key",
                )
                self.assertIsNone(err)
                self.assertEqual(res["rating"], 4.3)
                self.assertEqual(res["user_ratings_total"], 142)
                self.assertEqual(res["reviews_sentiment"], "CRITICO_NEGATIVO")
                self.assertTrue(len(res["alertas_comunidade"]) >= 2)
            finally:
                gmaps_scraper.GMAPS_CACHE_PATH = orig_cache
                gmaps_scraper.urllib.request.urlopen = orig_urlopen


if __name__ == "__main__":
    unittest.main()
