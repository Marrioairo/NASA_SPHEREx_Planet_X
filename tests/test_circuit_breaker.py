"""Circuit breaker of the SIA search: fail fast while the archive is down, without losing saved searches."""
import time

import pytest

import spherex as sx


@pytest.fixture(autouse=True)
def offline(monkeypatch, tmp_path):
    monkeypatch.setattr(sx.CACHE, "root", str(tmp_path))
    monkeypatch.setattr(sx.CFG, "collections", ["spherex_dr1", "spherex_qr3"])
    monkeypatch.setitem(sx.CFG.data, "auto_discover", False)
    sx._record_sia_success()
    yield
    sx._record_sia_success()


def test_open_circuit_fails_fast_and_recovers(monkeypatch):
    calls = []
    monkeypatch.setattr(sx, "http_get", lambda url, **k: calls.append(url))
    sx._record_sia_failure("502 Proxy Error (archive busy)")
    st = sx.sia_circuit_status()
    assert st["state"] == "OPEN" and st["failures"] == 1 and "502" in st["last_error"]
    t0 = time.time()
    assert sx.sia_query(100.0, 20.0) == []
    assert time.time() - t0 < 0.5 and calls == []
    assert all(v.get("error") for v in sx.LAST_SIA.values())  # run_job then falls back to the DR1 cube
    with sx._CIRCUIT_LOCK:
        sx._SIA_CIRCUIT["last_failure"] = time.time() - 35.0  # past the 30 s cool-down
    assert sx.sia_circuit_status()["state"] == "HALF-OPEN"


def test_opens_only_when_every_release_fails(monkeypatch):
    from tests.test_synthetic import sia_votable

    def one_down(url, **k):
        if "spherex_dr1&" in url:
            raise RuntimeError("502 Bad Gateway")
        return sia_votable()
    monkeypatch.setattr(sx, "http_get", one_down)
    assert len(sx.sia_query(100.0, 20.0)) > 0
    assert sx.sia_circuit_status()["state"] == "CLOSED"

    def all_down(url, **k):
        raise RuntimeError("502 Bad Gateway")
    monkeypatch.setattr(sx, "http_get", all_down)
    assert sx.sia_query(100.0, 20.0) == []
    assert sx.sia_circuit_status()["state"] == "OPEN"


def test_open_circuit_still_uses_saved_searches():
    from tests.test_synthetic import sia_votable
    for coll in sx.CFG.collections:
        sx.CACHE.put(f"{sx.CFG['sia_url']}?COLLECTION={coll}&POS=CIRCLE+{100.0:.7f}+{20.0:.7f}+{1 / 3600:.7f}&RESPONSEFORMAT=VOTABLE", sia_votable())
    sx._record_sia_failure("503")
    assert len(sx.sia_query(100.0, 20.0)) > 0
