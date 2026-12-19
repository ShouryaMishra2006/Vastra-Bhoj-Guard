"""
USDA ComBase / Ratkowsky (1982) Parity Tests for Bacillus cereus Growth Kinetics
plus Open-Meteo Historical North-India Winter Archive Verification.

References:
  - Ratkowsky, D.A. et al. (1982), "Relationship between temperature and growth rate
    of bacterial cultures", J. Bacteriol. 149(1): 1-5.
  - USDA ARS ComBase / ICMSF Microorganisms in Foods 5 (Bacillus cereus vegetative
    doubling time ranges across 10°C–37°C in neutral pH cooked starch/dairy matrices).
"""

from __future__ import annotations

import json
from pathlib import Path
import pytest

from services.bhojguard.engine import (
    ContainerDepth,
    FoodClass,
    compute_ratkowsky_growth,
    evaluate_food_safety,
)


# Published experimental doubling-time bands (hours) for Bacillus cereus across 10°C–37°C
@pytest.mark.parametrize(
    "temp_c,min_doubling_h,max_doubling_h",
    [
        (10.0, 8.0, 22.0),   # Cool winter air: slow but real growth (~14.8 h doubling)
        (15.0, 3.0, 7.5),    # Mild winter evening (~4.4 h doubling)
        (20.0, 1.4, 3.5),    # Heated wedding pandal (~2.1 h doubling)
        (25.0, 0.8, 2.0),    # Warm indoor buffet (~1.2 h doubling)
        (30.0, 0.5, 1.3),    # Rapid mesophilic growth (~0.79 h doubling)
        (37.0, 0.3, 0.9),    # Optimal growth (~0.49 h / ~30 min doubling)
    ],
)
def test_combase_bacillus_cereus_doubling_time_parity(
    temp_c: float, min_doubling_h: float, max_doubling_h: float
):
    m = compute_ratkowsky_growth(temp_c, 2.0)
    assert m.doubling_time_hours is not None
    assert min_doubling_h <= m.doubling_time_hours <= max_doubling_h, (
        f"At {temp_c}°C expected doubling time in [{min_doubling_h}, {max_doubling_h}] h, "
        f"got {m.doubling_time_hours} h"
    )


def test_real_open_meteo_north_india_archive_integrity_and_regulatory_coverage():
    archive_path = Path(__file__).resolve().parents[2] / "data" / "north_india_winter_history.json"
    assert archive_path.exists(), "Real Open-Meteo historical archive file missing"
    data = json.loads(archive_path.read_text(encoding="utf-8"))
    records = data["records"]
    assert len(records) == 5

    regimes_seen = set()
    for rec in records:
        assert "archive-api.open-meteo.com" in rec["sourceUrl"]
        res = evaluate_food_safety(
            food_class=rec["recommendedFood"],
            container_depth=rec["recommendedDepth"],
            hours_unrefrigerated=float(rec["recommendedHours"]),
            pickup_eta_minutes=30,
            ambient_temp_c=float(rec["ambientTempC"]),
        )
        regimes_seen.add((res.in_danger_zone, res.temperature_multiplier))

    # Archive must prove all three real regimes: cold-held (0.0x), winter Danger Zone (1.0x), >32°C 1-Hr Rule (2.0x)
    assert (False, 0.0) in regimes_seen, "Missing real <4°C cold-hold night in archive"
    assert (True, 1.0) in regimes_seen, "Missing real 4°C–32°C winter Danger Zone night in archive"
    assert (True, 2.0) in regimes_seen, "Missing real >32°C USDA 1-Hour Rule event in archive"
