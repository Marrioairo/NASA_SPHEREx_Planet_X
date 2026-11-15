"""Test High-Availability Circuit Breaker for SPHEREx SIA queries."""
import os
import sys
import time
from unittest import mock
import requests

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import spherex as sx


def test_circuit_breaker_mechanism():
    # Ensure fresh state
    sx._record_sia_success()
    assert sx.sia_circuit_status()["state"] == "CLOSED"

    # Simulate 502 failure from archive
    sx._record_sia_failure("502 Proxy Error (archive busy)")
    st = sx.sia_circuit_status()
    assert st["state"] == "OPEN"
    assert st["failures"] == 1
    assert "502" in st["last_error"]

    # When OPEN, sia_query must fail fast and not make any HTTP requests
    t0 = time.time()
    res = sx.sia_query(100.0, 20.0)
    dt = time.time() - t0
    assert res == []
    assert dt < 0.1  # Must return instantaneously (< 100ms)

    # Test recovery / cooldown transition
    with sx._CIRCUIT_LOCK:
        sx._SIA_CIRCUIT["last_failure"] = time.time() - 35.0  # past 30s cooldown
    assert sx.sia_circuit_status()["state"] == "HALF-OPEN"

    # Reset
    sx._record_sia_success()
    assert sx.sia_circuit_status()["state"] == "CLOSED"
    print("Circuit breaker unit test passed successfully!")


if __name__ == "__main__":
    test_circuit_breaker_mechanism()
