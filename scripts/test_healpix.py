from astropy_healpix import HEALPix
from astropy.coordinates import SkyCoord
import astropy.units as u

hp = HEALPix(nside=32, order='nested', frame='icrs')
coord = SkyCoord(171.172708 * u.deg, 50.823333 * u.deg)
ipix = hp.skycoord_to_healpix(coord)
dir_num = (ipix // 10000) * 10000
print(f"RA 171.172708, Dec 50.823333 -> NESTED IPIX: {ipix}, Dir: Dir{dir_num}")
print(f"S3 URL: https://nasa-irsa-spherex.s3.us-east-1.amazonaws.com/dr1/hips5_cube/hips_20261026/Norder5/Dir{dir_num}/Npix{ipix}_cube.fits")
