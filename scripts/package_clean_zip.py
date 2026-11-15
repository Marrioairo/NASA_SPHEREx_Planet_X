import os, zipfile

zip_name = "spherex-viewer.zip"
artifact_zip = r"C:\Users\carlo\.gemini\antigravity\brain\8deae999-30b4-425d-880f-3d8b0fb019ee\spherex-viewer.zip"

include_patterns = [
    "app.py",
    "spherex.py",
    "config.json",
    "requirements.txt",
    "Dockerfile",
    "Procfile",
    "README.md",
    "run_frontend_azure.bat",
    "run_linux_mac.sh",
    "run_windows.bat",
    "build_benchmarks_windows.bat",
    "deploy/AZURE.md",
    "deploy/azure_setup.sh",
    "static/index.html",
    "static/style.css",
    "static/app.js",
    "static/movers.js",
    "static/i18n.js",
    "static/config.js",
    "static/targets.json",
    "static/vendor/ALADIN-LICENSE.txt",
    "static/vendor/GIFENC-LICENSE.md",
    "static/vendor/aladin.js",
    "static/vendor/gifenc.js",
    "data/benchmarks/README.txt",
    "data/benchmarks/barnard.json",
    "data/benchmarks/epsindib.json",
    "data/benchmarks/rdra.json",
    "data/benchmarks/rwaur.json",
    "data/benchmarks/wise0855.json",
    "tests/__init__.py",
    "tests/test_synthetic.py",
    "tests/movers_sim.js",
    "tests/serve_fake.py",
    "tools/build_benchmarks.py"
]

for out_path in [zip_name, artifact_zip]:
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as z:
        for rel in sorted(include_patterns):
            if os.path.exists(rel):
                z.write(rel, rel)
                print(f"Added {rel} ({os.path.getsize(rel)} bytes)")
            else:
                print(f"WARNING: missing {rel}")
    print(f"\nCreated {out_path} ({os.path.getsize(out_path)/1024:.1f} KB)\n")
