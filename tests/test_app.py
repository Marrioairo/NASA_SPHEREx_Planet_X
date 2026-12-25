"""Server: start-up module, health probes, benchmarks and protection of the candidates."""
import json
import os

import pytest

import app as webapp
import spherex as sx


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setattr(webapp, "CAND_FILE", str(tmp_path / "candidates.json"))
    monkeypatch.setattr(webapp, "WRITE_TOKEN", "")
    return webapp.app.test_client()


def test_gunicorn_target_is_the_flask_app():
    """`gunicorn app:app` must import app.py: a package called app/ would hide it."""
    assert os.path.basename(webapp.__file__) == "app.py" and hasattr(webapp.app, "test_client")


@pytest.mark.parametrize("url", ["/", "/healthz", "/readyz", "/api/health", "/api/benchmarks"])
def test_basic_pages(client, url):
    assert client.get(url).status_code == 200


def test_candidates_need_the_token(client, monkeypatch):
    monkeypatch.setattr(webapp, "WRITE_TOKEN", "s3cret")
    body = {"ra": 10, "dec": 5}
    for h in ({}, {"X-Spherex-Token": "wrong"}, {"X-Spherex-Token": "ñ"}):
        assert client.post("/api/candidates", json=body, headers=h).status_code == 403
        assert client.delete("/api/candidates/PX-001", headers=h).status_code == 403
    assert client.post("/api/candidates", json=body, headers={"X-Spherex-Token": "s3cret"}).status_code == 200


def test_candidate_fields_are_validated(client):
    assert client.post("/api/candidates", json={"ra": 10, "dec": 5, "pa_deg": "<img src=x onerror=alert(1)>"}).status_code == 400
    assert client.post("/api/candidates", json={"ra": 10, "dec": 95}).status_code == 400
    c = client.post("/api/candidates", json={"ra": 10, "dec": 5, "rate_arcsec_yr": 8.1, "evil": "x", "notes": "n" * 5000}).get_json()
    assert c["id"] == "PX-001" and c["rate_arcsec_yr"] == 8.1 and "evil" not in c and len(c["notes"]) == 2000


def test_damaged_candidates_file_uses_the_backup(client):
    client.post("/api/candidates", json={"ra": 10, "dec": 5})
    with open(webapp.CAND_FILE, "w") as f:
        f.write("{damaged")
    assert [c["id"] for c in client.get("/api/candidates").get_json()] == ["PX-001"]


def test_benchmarks_are_real_and_loadable():
    """The page needs {label, built, result}; every exposure must be a real IRSA product, never a simulation."""
    with open(os.path.join(sx.HERE, "static", "targets.json"), encoding="utf-8") as f:
        keys = json.load(f)["targets"]
    for k in keys:
        with open(os.path.join(webapp.BENCH_DIR, f"{k}.json"), encoding="utf-8") as f:
            doc = json.load(f)
        assert doc["key"] == k and doc["label"] and doc["built"]
        r = doc["result"]
        assert r["frames"] and r["exposures"] and len({x["epoch"] for x in r["frames"]}) >= 2
        for e in r["exposures"]:
            assert "synthetic" not in str(e["version"]).lower() and "level2_" in e["url"], e["url"]
