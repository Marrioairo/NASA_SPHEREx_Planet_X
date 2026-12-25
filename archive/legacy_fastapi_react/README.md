# Archived prototype (FastAPI + DuckDB + React)

**Not part of the product. Do not deploy it or use its output as science.**

The first version of the project, kept for reference. It was archived because:

* `app/services/spherex_engine.py` **simulates** its images: any coordinate returns generated frames (marked
  `SPHEREx_Synthetic_2.0`) with made-up IRSA links, and `planet_x` is an invented object;
* the folder `app/` hid the real server `app.py`, so `gunicorn app:app` could not start;
* its "Planet X" uses a parallax of 10–20″ in 6 months; the real value for 300–800 AU is 516–1375″.

The current product is the Flask server (`app.py`, `spherex.py`) and the page in `static/`: see the main README.

To run its tests, from this folder: `pip install pytest fastapi duckdb pydantic httpx numpy astropy requests`,
`python scripts/generate_spherex_parquet.py`, `python -m pytest -c /dev/null --rootdir . tests`; and `npm ci && npm test` for the React part.

One test (`test_root_serves_public_web_tool`) fails here because it needs the `static/` page, which stayed in the product.
