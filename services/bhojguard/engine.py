"""
Pure-Python FSSAI/FDA/USDA Regulatory Food-Safety Engine + Ratkowsky/ComBase Microbiology Model.

"Winter air isn't a fridge — 4°C to 60°C is still the Danger Zone."

Regulatory citations (hard verdict & remaining_safe_minutes):
  1. FSSAI Schedule 4 / USDA FSIS / FDA Food Code: 4°C–60°C Danger Zone.
  2. FSANZ / FDA Food Code §3-501.19 (2-Hour / 4-Hour Rule):
       - <= 2 hrs (120 min) cumulative Danger Zone: Safe to donate / refrigerate (DONATE_TIER_A).
       - > 2 hrs and < 4 hrs (120–240 min): Immediate use / reheat to 75°C only (REHEAT_ONLY).
       - >= 4 hrs (240 min): Must discard / compost (COMPOST_ONLY).
  3. USDA FSIS Hot-Weather 1-Hour Rule (> 32°C / 90°F):
       - Above 32°C inside the Danger Zone, safe time halves (2.0x exposure rate).
  4. FDA Food Code §3-501.15 (Shallow-Pan Cooling, <= 5 cm):
       - Deep vessels (> 10 cm) trap core heat; modeled as an explicit +30 min cooling-lag
         penalty (+15 min for medium 5–10 cm dishes, 0 min for <= 5 cm shallow trays).
  5. FDA Bad Bug Book / FSSAI Cooked Rice Bacillus cereus Toxin Guard:
       - Heat-stable cereulide toxin forms in Danger Zone; reheating is strictly blocked
         and cooked rice is never assigned REHEAT_ONLY.

Predictive microbiology citation (continuous bacterial growth metrics):
  - Ratkowsky et al. (1982), J. Bacteriol. 149(1):1–5; USDA ComBase parameters for
    Bacillus cereus (T_min = 4.0°C, T_opt = 37.0°C, T_max = 50.0°C, b = 0.036 h^-0.5 °C^-1).
"""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass
from enum import Enum
from typing import Any


class FoodClass(str, Enum):
    DAIRY_PANEER = "DAIRY_PANEER"
    COOKED_RICE = "COOKED_RICE"
    DRY_MITHAI = "DRY_MITHAI"


class ContainerDepth(str, Enum):
    SHALLOW = "SHALLOW"   # <= 5 cm (FDA §3-501.15 compliant shallow pan)
    MEDIUM = "MEDIUM"     # 5 - 10 cm (standard chafing dish)
    DEEP = "DEEP"         # > 10 cm (degchi / deep handi — traps core heat)


class FoodVerdict(str, Enum):
    DONATE_TIER_A = "DONATE_TIER_A"
    REHEAT_ONLY = "REHEAT_ONLY"
    COMPOST_ONLY = "COMPOST_ONLY"


# Citable regulatory boundaries (°C)
DANGER_ZONE_MIN_C = 4.0
DANGER_ZONE_MAX_C = 60.0
USDA_HOT_WEATHER_C = 32.0  # 90°F -> USDA 1-hour rule (2.0x rate)

# Citable hard discard ceilings (minutes in Danger Zone)
MAX_SAFE_EXPOSURE_MIN: dict[FoodClass, int] = {
    FoodClass.DAIRY_PANEER: 240,  # FSANZ/FDA 4-hour hard discard cap
    FoodClass.COOKED_RICE: 120,   # Bacillus cereus toxin guard (2-hour hard cap)
    FoodClass.DRY_MITHAI: 480,    # Low water-activity (a_w < 0.85) dry sweets cap
}

# Donation cutoff (max cumulative effective Danger Zone minutes allowed for DONATE_TIER_A)
DONATE_MAX_EXPOSURE_MIN: dict[FoodClass, int] = {
    FoodClass.DAIRY_PANEER: 120,  # FSANZ/FDA 2-hour rule for donation/refrigeration
    FoodClass.COOKED_RICE: 90,    # Leaves >= 30 min buffer before 120-min toxin cap
    FoodClass.DRY_MITHAI: 360,    # 6-hour donation cutoff for dry sweets
}

# Explicit FDA Food Code §3-501.15 cooling-lag safety penalty (minutes, only in Danger Zone)
DEPTH_COOLING_PENALTY_MIN: dict[ContainerDepth, int] = {
    ContainerDepth.SHALLOW: 0,    # <= 5 cm compliant
    ContainerDepth.MEDIUM: 15,    # 5–10 cm moderate core heat retention
    ContainerDepth.DEEP: 30,      # > 10 cm deep vessel cooling lag
}

# Ratkowsky (1982) / USDA ComBase parameters for Bacillus cereus
RATKOWSKY_T_MIN_C = 4.0
RATKOWSKY_T_OPT_C = 37.0
RATKOWSKY_T_MAX_C = 50.0
RATKOWSKY_B = 0.036  # h^(-1/2) * °C^(-1)


def temperature_risk_multiplier(ambient_temp_c: float) -> float:
    """
    Return exact regulatory Danger Zone exposure rate multiplier:
      - < 4.0°C (cold-held) or > 60.0°C (hot-held): 0.0x (outside Danger Zone)
      - 4.0°C to 32.0°C: 1.0x (standard FSANZ/FDA 2-hour / 4-hour clock)
      - 32.01°C to 60.0°C: 2.0x (USDA FSIS > 32°C / 90°F 1-hour rule)
    """
    if ambient_temp_c < DANGER_ZONE_MIN_C or ambient_temp_c > DANGER_ZONE_MAX_C:
        return 0.0
    if ambient_temp_c > USDA_HOT_WEATHER_C:
        return 2.0
    return 1.0


@dataclass(frozen=True)
class RatkowskyMetrics:
    model: str
    t_min_c: float
    t_opt_c: float
    t_max_c: float
    growth_rate_per_hour: float
    doubling_time_hours: float | None
    estimated_generations: float
    log10_growth: float

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def compute_ratkowsky_growth(ambient_temp_c: float, total_hours: float) -> RatkowskyMetrics:
    """
    Compute continuous bacterial growth metrics using Ratkowsky et al. (1982)
    square-root model parameterized for Bacillus cereus (USDA ComBase).
    """
    if ambient_temp_c <= RATKOWSKY_T_MIN_C or ambient_temp_c >= RATKOWSKY_T_MAX_C:
        mu = 0.0
    elif ambient_temp_c <= RATKOWSKY_T_OPT_C:
        mu = (RATKOWSKY_B * (ambient_temp_c - RATKOWSKY_T_MIN_C)) ** 2
    else:
        # Linear decline of sqrt(mu) from T_opt (37°C) to T_max (50°C)
        mu_opt = (RATKOWSKY_B * (RATKOWSKY_T_OPT_C - RATKOWSKY_T_MIN_C)) ** 2
        frac = (RATKOWSKY_T_MAX_C - ambient_temp_c) / (RATKOWSKY_T_MAX_C - RATKOWSKY_T_OPT_C)
        mu = mu_opt * max(0.0, frac)

    if mu > 1e-9:
        doubling_h = round(math.log(2.0) / mu, 2)
        generations = round((mu * max(0.0, total_hours)) / math.log(2.0), 2)
        log10_growth = round(generations * math.log10(2.0), 2)
    else:
        doubling_h = None
        generations = 0.0
        log10_growth = 0.0

    return RatkowskyMetrics(
        model="Ratkowsky (1982) / USDA ComBase (Bacillus cereus)",
        t_min_c=RATKOWSKY_T_MIN_C,
        t_opt_c=RATKOWSKY_T_OPT_C,
        t_max_c=RATKOWSKY_T_MAX_C,
        growth_rate_per_hour=round(mu, 4),
        doubling_time_hours=doubling_h,
        estimated_generations=generations,
        log10_growth=log10_growth,
    )


@dataclass(frozen=True)
class FoodAssessmentInput:
    food_class: FoodClass
    container_depth: ContainerDepth
    hours_unrefrigerated: float
    pickup_eta_minutes: int
    ambient_temp_c: float


@dataclass(frozen=True)
class FoodAssessmentResult:
    food_class: str
    container_depth: str
    hours_unrefrigerated: float
    pickup_eta_minutes: int
    ambient_temp_c: float
    in_danger_zone: bool
    temperature_multiplier: float
    depth_penalty_minutes: int
    effective_exposure_minutes: int
    max_safe_minutes: int
    remaining_safe_minutes: int
    timeout_seconds: int
    verdict: str
    recommended_route: str
    bacillus_cereus_toxin_risk: bool
    reheat_blocked: bool
    borderline_margin: bool
    regulatory_standard: str
    ratkowsky: RatkowskyMetrics
    reasons: tuple[str, ...]

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["reasons"] = list(self.reasons)
        return data


def _coerce_food_class(value: FoodClass | str) -> FoodClass:
    if isinstance(value, FoodClass):
        return value
    try:
        return FoodClass(str(value).upper())
    except ValueError as exc:
        raise ValueError(f"Unsupported food_class: {value!r}") from exc


def _coerce_depth(value: ContainerDepth | str) -> ContainerDepth:
    if isinstance(value, ContainerDepth):
        return value
    try:
        return ContainerDepth(str(value).upper())
    except ValueError as exc:
        raise ValueError(f"Unsupported container_depth: {value!r}") from exc


def evaluate_food_safety(
    food_class: FoodClass | str,
    container_depth: ContainerDepth | str,
    hours_unrefrigerated: float,
    pickup_eta_minutes: int,
    ambient_temp_c: float,
) -> FoodAssessmentResult:
    """
    Deterministic regulatory food-safety evaluator (FSANZ/FDA 2-hr/4-hr rule +
    USDA > 32°C 1-hr rule + FDA §3-501.15 depth penalty) paired with Ratkowsky/ComBase
    continuous bacterial growth metrics.
    """
    fc = _coerce_food_class(food_class)
    depth = _coerce_depth(container_depth)

    if hours_unrefrigerated < 0 or hours_unrefrigerated > 72:
        raise ValueError("hours_unrefrigerated must be between 0 and 72.")
    if pickup_eta_minutes < 0 or pickup_eta_minutes > 1440:
        raise ValueError("pickup_eta_minutes must be between 0 and 1440.")
    if ambient_temp_c < -40.0 or ambient_temp_c > 120.0:
        raise ValueError("ambient_temp_c must be between -40 and 120.")

    in_danger_zone = DANGER_ZONE_MIN_C <= ambient_temp_c <= DANGER_ZONE_MAX_C
    temp_mult = temperature_risk_multiplier(ambient_temp_c)
    depth_penalty = DEPTH_COOLING_PENALTY_MIN[depth] if in_danger_zone else 0

    unrefrigerated_minutes = hours_unrefrigerated * 60.0
    effective_prior_minutes = (unrefrigerated_minutes * temp_mult) + depth_penalty
    effective_transit_minutes = pickup_eta_minutes * temp_mult
    total_effective_minutes = int(round(effective_prior_minutes + effective_transit_minutes))

    max_safe = MAX_SAFE_EXPOSURE_MIN[fc]
    donate_cutoff = DONATE_MAX_EXPOSURE_MIN[fc]
    remaining_before_transit = max(0, int(round(max_safe - effective_prior_minutes)))
    remaining_after_transit = max(0, int(round(max_safe - (effective_prior_minutes + effective_transit_minutes))))

    ratkowsky = compute_ratkowsky_growth(ambient_temp_c, hours_unrefrigerated + (pickup_eta_minutes / 60.0))

    reasons: list[str] = []
    if in_danger_zone:
        if ambient_temp_c > USDA_HOT_WEATHER_C:
            regulatory_standard = "USDA FSIS >32°C 1-Hour Rule (2.0x) + FSANZ/FDA 2h/4h Rule"
            reasons.append(
                f"Ambient temperature {ambient_temp_c:.1f}°C exceeds 32°C (90°F): USDA 1-Hour Rule applies (2.0x Danger Zone rate)."
            )
        else:
            regulatory_standard = "FSANZ / FDA 2-Hour / 4-Hour Rule (4°C–60°C Danger Zone)"
            reasons.append(
                f"Ambient temperature {ambient_temp_c:.1f}°C is inside the 4°C–60°C Danger Zone — winter air is not a refrigerator."
            )
    elif ambient_temp_c < DANGER_ZONE_MIN_C:
        regulatory_standard = "FSSAI / FDA Cold-Holding (< 4°C — Outside Danger Zone)"
        reasons.append(
            f"Ambient temperature {ambient_temp_c:.1f}°C is below 4°C (cold-held), halting Danger Zone bacterial growth."
        )
    else:
        regulatory_standard = "FSSAI / FDA Hot-Holding (> 60°C — Outside Danger Zone)"
        reasons.append(
            f"Ambient temperature {ambient_temp_c:.1f}°C is above 60°C (hot-held), suppressing bacterial growth."
        )

    if depth == ContainerDepth.DEEP and in_danger_zone:
        reasons.append(
            "FDA Food Code §3-501.15 warning: deep vessels (> 10 cm) trap core warmth (+30 min cooling-lag safety penalty)."
        )
    elif depth == ContainerDepth.MEDIUM and in_danger_zone:
        reasons.append(
            "Medium-depth dish (5–10 cm) cools slower than a <= 5 cm shallow tray (+15 min cooling-lag safety penalty)."
        )

    bacillus_cereus_toxin_risk = False
    reheat_blocked = False

    if fc == FoodClass.COOKED_RICE:
        # Heat-stable Bacillus cereus emetic toxin (cereulide) cannot be destroyed by reheating.
        if in_danger_zone and (effective_prior_minutes >= max_safe or total_effective_minutes >= max_safe or hours_unrefrigerated >= 2.0):
            bacillus_cereus_toxin_risk = True
            reheat_blocked = True
            verdict = FoodVerdict.COMPOST_ONLY
            remaining_safe = 0
            recommended_route = "COMPOST_BIOGAS"
            reasons.append(
                "Cooked rice left in the 4°C–60°C Danger Zone can form heat-stable Bacillus cereus toxins that reheating cannot destroy. Donation and reheating are both blocked."
            )
        elif total_effective_minutes <= donate_cutoff and remaining_after_transit >= 30:
            verdict = FoodVerdict.DONATE_TIER_A
            remaining_safe = remaining_after_transit
            recommended_route = "NGO_DONATION"
            reasons.append(
                f"Safe for immediate NGO donation with {remaining_safe} safe minutes left after {pickup_eta_minutes}-minute pickup."
            )
        else:
            # Rice never degrades into REHEAT_ONLY
            bacillus_cereus_toxin_risk = in_danger_zone
            reheat_blocked = True
            verdict = FoodVerdict.COMPOST_ONLY
            remaining_safe = 0
            recommended_route = "COMPOST_BIOGAS"
            reasons.append(
                "Remaining margin for cooked rice is too narrow to prevent Bacillus cereus toxin formation; reheating is blocked. Route to compost or bio-gas."
            )
    else:
        if total_effective_minutes <= donate_cutoff and remaining_after_transit > 0:
            verdict = FoodVerdict.DONATE_TIER_A
            remaining_safe = remaining_after_transit
            recommended_route = "NGO_DONATION"
            reasons.append(
                f"Within the safe donation window ({total_effective_minutes} <= {donate_cutoff} min) with {remaining_safe} safe minutes remaining after {pickup_eta_minutes}-minute pickup."
            )
        elif total_effective_minutes < max_safe and remaining_after_transit > 0:
            verdict = FoodVerdict.REHEAT_ONLY
            remaining_safe = remaining_after_transit
            recommended_route = "CONTROLLED_REHEAT"
            reasons.append(
                f"Past the 2-hour donation window ({total_effective_minutes} min used; {remaining_safe} min before 4-hour discard cap). Do not donate — reheat thoroughly to 75°C now or divert to compost."
            )
        else:
            verdict = FoodVerdict.COMPOST_ONLY
            remaining_safe = 0
            recommended_route = "COMPOST_BIOGAS"
            reasons.append(
                f"Hard regulatory discard limit reached ({total_effective_minutes} >= {max_safe} min). Divert immediately to compost or bio-gas."
            )

    # Borderline margin flag for Cedar vulnerable-shelter protection (elder homes & orphanages)
    borderline_margin = (
        verdict != FoodVerdict.DONATE_TIER_A
        or remaining_safe < 60
        or remaining_before_transit < 60
    )

    return FoodAssessmentResult(
        food_class=fc.value,
        container_depth=depth.value,
        hours_unrefrigerated=round(hours_unrefrigerated, 2),
        pickup_eta_minutes=int(pickup_eta_minutes),
        ambient_temp_c=round(ambient_temp_c, 1),
        in_danger_zone=in_danger_zone,
        temperature_multiplier=temp_mult,
        depth_penalty_minutes=depth_penalty,
        effective_exposure_minutes=total_effective_minutes,
        max_safe_minutes=max_safe,
        remaining_safe_minutes=remaining_safe,
        timeout_seconds=remaining_safe * 60,
        verdict=verdict.value,
        recommended_route=recommended_route,
        bacillus_cereus_toxin_risk=bacillus_cereus_toxin_risk,
        reheat_blocked=reheat_blocked,
        borderline_margin=borderline_margin,
        regulatory_standard=regulatory_standard,
        ratkowsky=ratkowsky,
        reasons=tuple(reasons),
    )
