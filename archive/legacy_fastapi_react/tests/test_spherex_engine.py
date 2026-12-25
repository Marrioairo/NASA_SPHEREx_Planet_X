import pytest
from app.main import get_benchmark_dataset, api_resolve, api_catalog
import app.services.spherex_engine as sx

def test_benchmark_endpoint_wise0855():
    data = get_benchmark_dataset("wise0855")
    assert "frames" in data
    assert len(data["frames"]) == 18
    assert "exposures" in data
    assert len(data["exposures"]) == 72
    assert "grid" in data
    assert data["grid"]["nx"] > 0

def test_benchmark_endpoint_planet_x():
    data = get_benchmark_dataset("planet_x")
    assert len(data["frames"]) == 18
    assert data["params"]["ra"] == 210.125
    assert data["params"]["dec"] == -15.4

def test_resolve_endpoint_simbad_local():
    data = api_resolve(q="WISE 0855-0714")
    assert abs(data["ra"] - 133.795) < 0.1
    assert abs(data["dec"] - (-7.245)) < 0.1
    assert abs(data["pmra"]) > 5000

def test_gaia_catalog_endpoint():
    data = api_catalog(name="gaia", ra=133.795, dec=-7.245, radius=0.05)
    assert data["catalog"] == "gaia"
    assert "rows" in data
    assert len(data["rows"]) > 0

def test_job_submission_and_status():
    params = {"ra": 133.795, "dec": -7.245, "fov": 4.0, "detectors": [1, 2, 3, 4, 5, 6], "group": "epoch"}
    job = sx.submit_job(params)
    assert job.id is not None
    assert job.status in ("queued", "running", "done")
