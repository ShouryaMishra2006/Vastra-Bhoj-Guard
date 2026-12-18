"""
Pure-Python FSSAI/FDA Danger Zone (4°C - 60°C) cumulative food-safety calculator.

"Winter air isn't a fridge — 4°C to 60°C is still the Danger Zone."

Zero external dependencies. Deterministic, auditable math used as the source of
truth for Step Functions timeouts, Cedar authorization, and Bedrock fact-checking.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from enum import Enum
from typing import Any


class FoodClass(str, Enum):
    DAIRY_PANEER = "DAIRY_PANEER"
    COOKED_RICE = "COOKED_RICE"
    DRY_MITHAI = "DRY_MITHAI"


class ContainerDepth(str, Enum):
    SHALLOW = "SHALLOW"   # <= 5 cm (cools quickly)
    MEDIUM = "MEDIUM"     # 5 - 10 cm (standard chafing dish / steel tray)
    DEEP = "DEEP"         # > 10 cm (degchi / deep handi — traps core heat)


class FoodVerdict(str, Enum):
    DONATE_TIER_A = "DONATE_TIER_A"
    REHEAT_ONLY = "REHEAT_ONLY"
    COMPOST_ONLY = "COMPOST_ONLY"


# FSSAI / FDA Danger Zone boundaries (°C)
DANGER_ZONE_MIN_C = 4.0
DANGER_ZONE_MAX_C = 60.0

# Max cumulative effective exposure budgets (minutes) inside the Danger Zone
MAX_SAFE_EXPOSURE_MIN: dict[FoodClass, int] = {
    FoodClass.DAIRY_PANEER: 240,   # 4.0 hours hard cap for paneer/dairy gravies
    FoodClass.COOKED_RICE: 180,    # 3.0 hours cap; Bacillus cereus toxin guard below
    FoodClass.DRY_MITHAI: 480,     # 8.0 hours cap for low water-activity dry sweets
}

# Minimum remaining safe margin (minutes) required for Tier-A NGO donation
TIER_A_MIN_MARGIN_MIN: dict[FoodClass, int] = {
    FoodClass.DAIRY_PANEER: 45,
    FoodClass.COOKED_RICE: 45,
    FoodClass.DRY_MITHAI: 60,
}

# Cooked rice Bacillus cereus heat-stable cereulide toxin threshold (minutes in Danger Zone)
RICE_TOXIN_THRESHOLD_MIN = 120

# Container depth heat-retention multipliers (only amplified in Danger Zone)
DEPTH_MULTIPLIER: dict[ContainerDepth, float] = {
    ContainerDepth.SHALLOW: 1.00,
    ContainerDepth.MEDIUM: 1.15,
    ContainerDepth.DEEP: 1.35,
}


def temperature_risk_multiplier(ambient_temp_c: float) -> float:
    """Return bacterial growth multiplier for ambient temperature in °C."""
    if ambient_temp_c < DANGER_ZONE_MIN_C:
        # Below 4°C behaves like refrigeration — slow microbial growth
        return 0.25
    if ambient_temp_c > DANGER_ZONE_MAX_C:
        # Above 60°C hot holding — growth suppressed, quality still degrades slowly
        return 0.35
    if ambient_temp_c <= 15.0:
        # Cool North India winter air (4°C - 15°C): STILL IN THE DANGER ZONE
        return 1.00
    if ambient_temp_c <= 25.0:
        # Indoor heated wedding hall / pandal (15°C - 25°C)
        return 1.25
    if ambient_temp_c <= 45.0:
        # Peak mesophilic bacterial growth (25°C - 45°C)
        return 1.60
    # Lukewarm holding (45°C - 60°C)
    return 1.30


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
    depth_multiplier: float
    effective_exposure_minutes: int
    max_safe_minutes: int
    remaining_safe_minutes: int
    verdict: str
    recommended_route: str
    bacillus_cereus_toxin_risk: bool
    reheat_blocked: bool
    borderline_margin: bool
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
    Deterministic FSSAI/FDA 4°C-60°C Danger Zone evaluator.

    Raises ValueError on physically invalid inputs.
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
    depth_mult = DEPTH_MULTIPLIER[depth] if in_danger_zone else 1.00

    unrefrigerated_minutes = hours_unrefrigerated * 60.0
    effective_prior_minutes = unrefrigerated_minutes * temp_mult * depth_mult
    # Pickup transit continues accumulating exposure at the ambient rate
    effective_transit_minutes = pickup_eta_minutes * temp_mult
    total_effective_minutes = int(round(effective_prior_minutes + effective_transit_minutes))

    max_safe = MAX_SAFE_EXPOSURE_MIN[fc]
    remaining_before_transit = max(0, int(round(max_safe - effective_prior_minutes)))
    remaining_after_transit = max(0, int(round(max_safe - (effective_prior_minutes + effective_transit_minutes))))

    reasons: list[str] = []
    if in_danger_zone:
        reasons.append(
            f"Ambient temperature {ambient_temp_c:.1f}°C is inside the 4°C–60°C Danger Zone — winter air is not a refrigerator."
        )
    elif ambient_temp_c < DANGER_ZONE_MIN_C:
        reasons.append(
            f"Ambient temperature {ambient_temp_c:.1f}°C is below 4°C (cold-held), slowing bacterial growth."
        )
    else:
        reasons.append(
            f"Ambient temperature {ambient_temp_c:.1f}°C is above 60°C (hot-held), suppressing bacterial growth."
        )

    if depth == ContainerDepth.DEEP and in_danger_zone:
        reasons.append("Deep vessel traps core warmth in the Danger Zone, accelerating spoilage.")

    bacillus_cereus_toxin_risk = False
    reheat_blocked = False

    if fc == FoodClass.COOKED_RICE:
        # Heat-stable Bacillus cereus emetic toxin (cereulide) cannot be destroyed by reheating.
        if in_danger_zone and (effective_prior_minutes >= RICE_TOXIN_THRESHOLD_MIN or hours_unrefrigerated >= 2.0):
            bacillus_cereus_toxin_risk = True
            reheat_blocked = True
            verdict = FoodVerdict.COMPOST_ONLY
            remaining_safe = 0
            recommended_route = "COMPOST_BIOGAS"
            reasons.append(
                "Cooked rice left unrefrigerated in the Danger Zone can form heat-stable Bacillus cereus toxins that reheating cannot destroy. Blocked from donation and reheating."
            )
        elif remaining_after_transit >= TIER_A_MIN_MARGIN_MIN[fc]:
            verdict = FoodVerdict.DONATE_TIER_A
            remaining_safe = remaining_after_transit
            recommended_route = "NGO_DONATION"
            reasons.append(
                f"Safe for Tier-A NGO donation with {remaining_safe} minutes remaining after {pickup_eta_minutes}-minute pickup."
            )
        else:
            # Rice never degrades into REHEAT_ONLY — always route to compost if past safe margin
            bacillus_cereus_toxin_risk = in_danger_zone
            reheat_blocked = True
            verdict = FoodVerdict.COMPOST_ONLY
            remaining_safe = 0
            recommended_route = "COMPOST_BIOGAS"
            reasons.append(
                "Insufficient safe window for cooked rice before Bacillus cereus risk; reheating is blocked. Route to compost or bio-gas."
            )
    else:
        if remaining_after_transit >= TIER_A_MIN_MARGIN_MIN[fc]:
            verdict = FoodVerdict.DONATE_TIER_A
            remaining_safe = remaining_after_transit
            recommended_route = "NGO_DONATION"
            reasons.append(
                f"Safe for Tier-A NGO donation with {remaining_safe} minutes remaining after {pickup_eta_minutes}-minute pickup."
            )
        elif remaining_after_transit > 0:
            verdict = FoodVerdict.REHEAT_ONLY
            remaining_safe = remaining_after_transit
            recommended_route = "CONTROLLED_REHEAT"
            reasons.append(
                f"Only {remaining_safe} safe minutes left after transit — too tight for open donation. Bring to a rolling 75°C reheat immediately or divert to compost."
            )
        else:
            verdict = FoodVerdict.COMPOST_ONLY
            remaining_safe = 0
            recommended_route = "COMPOST_BIOGAS"
            reasons.append(
                f"Safe window exhausted ({total_effective_minutes} effective minutes >= {max_safe}-minute cap). Divert to compost or bio-gas."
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
        depth_multiplier=depth_mult,
        effective_exposure_minutes=total_effective_minutes,
        max_safe_minutes=max_safe,
        remaining_safe_minutes=remaining_safe,
        verdict=verdict.value,
        recommended_route=recommended_route,
        bacillus_cereus_toxin_risk=bacillus_cereus_toxin_risk,
        reheat_blocked=reheat_blocked,
        borderline_margin=borderline_margin,
        reasons=tuple(reasons),
    )
