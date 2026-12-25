"""The 102 channels must follow the official DR1 table (data/spectral_channels.json)."""
import spherex as sx


def test_table():
    rows = [r for d in range(1, 7) for r in sx.CHANNELS[d]]
    assert len(rows) == 102
    assert all(r["wl_min"] < r["wl"] < r["wl_max"] for r in rows)


def test_every_channel_maps_to_itself():
    for d, rows in sx.CHANNELS.items():
        for r in rows:
            assert sx.channel_center(d, r["channel"]) == r["wl"]
            for f in (0.15, 0.5, 0.85):  # away from the overlap with the neighbours
                assert sx.channel_of(d, r["wl_min"] + f * (r["wl_max"] - r["wl_min"])) == r["channel"]


def test_edges_and_bad_values():
    assert sx.channel_of(1, 0.70) == 0 and sx.channel_of(6, 5.1) == 16
    assert sx.channel_of(3, float("nan")) is None and sx.channel_of(3, None) is None and sx.channel_of(7, 2.0) is None
