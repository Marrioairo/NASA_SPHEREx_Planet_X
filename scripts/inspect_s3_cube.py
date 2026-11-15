import urllib.request
from astropy.io import fits
import io

url = "https://nasa-irsa-spherex.s3.us-east-1.amazonaws.com/dr1/hips5_cube/hips_20261026/Norder5/Dir0/Npix1489_cube.fits"

# Request first 120 KB to inspect extensions
req = urllib.request.Request(url, headers={"Range": "bytes=0-120000"})
with urllib.request.urlopen(req) as resp:
    data = resp.read()

# Parse HDU list with astropy
bio = io.BytesIO(data)
hdul = fits.open(bio, ignore_missing_end=True)
print("HDU LIST INFO:")
for i, hdu in enumerate(hdul):
    print(f"HDU {i}: Name={hdu.name}, Type={type(hdu).__name__}, NAXIS={hdu.header.get('NAXIS')}, NAXIS1={hdu.header.get('NAXIS1')}, NAXIS2={hdu.header.get('NAXIS2')}, NAXIS3={hdu.header.get('NAXIS3')}")
    if i == 1:
        print("  CTYPE1:", hdu.header.get("CTYPE1"), "CRVAL1:", hdu.header.get("CRVAL1"))
        print("  CTYPE2:", hdu.header.get("CTYPE2"), "CRVAL2:", hdu.header.get("CRVAL2"))
        print("  CTYPE3:", hdu.header.get("CTYPE3"), "CRVAL3:", hdu.header.get("CRVAL3"))
        print("  BUNIT:", hdu.header.get("BUNIT"))

