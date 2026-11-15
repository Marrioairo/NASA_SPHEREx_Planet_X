import os, shutil

src_root = r"c:\Users\carlo\NASA KRISHNA XPACE\docs\research\audit_new_upload\spherexview"
dst_root = r"c:\Users\carlo\NASA KRISHNA XPACE"

files_to_copy = [
    "app.py",
    "spherex.py",
    "config.json",
    "README.md",
    "run_frontend_azure.bat",
    "deploy/AZURE.md",
    "deploy/azure_setup.sh",
    "static/app.js",
    "static/config.js",
    "static/i18n.js",
    "static/index.html",
    "static/movers.js",
    "static/style.css",
    "static/targets.json",
    "static/vendor/GIFENC-LICENSE.md",
    "static/vendor/gifenc.js",
    "tests/test_synthetic.py",
    "tests/movers_sim.js",
]

for rel in files_to_copy:
    src = os.path.join(src_root, rel.replace("/", os.sep))
    dst = os.path.join(dst_root, rel.replace("/", os.sep))
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copy2(src, dst)
    print(f"Copied {rel} -> {os.path.getsize(dst)} bytes")

# Ensure planet_x.json is removed from data/benchmarks if it exists
planet_x_bench = os.path.join(dst_root, "data", "benchmarks", "planet_x.json")
if os.path.exists(planet_x_bench):
    os.remove(planet_x_bench)
    print("Removed planet_x.json from data/benchmarks (Planet X is user-discovered only)")

# Verify remaining benchmarks
bench_dir = os.path.join(dst_root, "data", "benchmarks")
print("Remaining benchmarks:", [f for f in os.listdir(bench_dir) if f.endswith(".json")])
