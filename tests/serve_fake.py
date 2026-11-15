"""Run the web app against the synthetic data (no network needed): python -m tests.serve_fake"""
import spherex as sx
from tests import test_synthetic as T
sx.http_get = T.fake_get
sx.CFG.data["auto_discover"] = False
import app
app.app.run(port=8765, threaded=True)
