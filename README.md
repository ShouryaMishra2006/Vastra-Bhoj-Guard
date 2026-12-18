# Vastra-Bhoj-Guard

> **"Winter air isn't a fridge — 4°C to 60°C is still the Danger Zone."**

**Vastra-Bhoj-Guard** is a festive winter travel, wedding (*shaadi*) food-safety, and circular winter-wear companion for North India (Gorakhpur, New Delhi, Manali, Shimla, and winter corridors such as NH-27 and the Yamuna Expressway).

Built with **Next.js 15 (App Router) + TypeScript + Python 3.12 + AWS CDK (Single Stack)**.

---

## Four Connected Pillars

1. **BhojGuard — Festive Wedding & Holiday Food-Safety Window**
   - Deterministic pure-Python food-safety engine (`services/bhojguard/engine.py`) grounded in citable standards:
     - **FSANZ / FDA Food Code §3-501.19 (2-Hour / 4-Hour Rule)** in the `4°C–60°C` Danger Zone (`0–2 hrs` safe to donate, `2–4 hrs` immediate reheat only, `>= 4 hrs` discard/compost).
     - **USDA FSIS Hot-Weather 1-Hour Rule (`> 32°C / 90°F`)**: doubles Danger Zone exposure rate (`2.0×`), halving safe windows in warm conditions; `< 4°C` (cold-held) and `> 60°C` (hot-held) accrue `0.0×` Danger Zone time.
     - **FDA Food Code §3-501.15 Shallow-Pan Cooling Penalty**: `0 min` for shallow trays (`<= 5 cm`), `+15 min` for medium dishes (`5–10 cm`), and `+30 min` for deep vessels (`> 10 cm` degchi/handi) when in the Danger Zone.
     - **Ratkowsky (1982) / USDA ComBase (*Bacillus cereus*) Predictive Microbiology**: reports continuous growth rate ($\mu$), doubling time, and estimated bacterial generations alongside the hard regulatory verdict.
   - Enforces the heat-stable *Bacillus cereus* toxin guard for cooked rice (never allows reheating once past safe limits).
   - **4 Cedar authorization guardrails** (`policies/bhojguard.cedar`, deployed to **Amazon Verified Permissions**):
     1. `forbid-donate-expired-batch`
     2. `forbid-reheat-risky-rice`
     3. `forbid-borderline-to-vulnerable-shelter` (protects elder homes and orphanages)
     4. `forbid-claim-without-valid-eta` (`pickupEtaMinutes <= remainingSafeMinutes`)
   - **AWS Step Functions (`waitForTaskToken`)** with dynamic timeout (`$.remainingSafeSeconds`) catching `States.Timeout` and auto-routing unclaimed batches to `COMPOST_BIOGAS`.
   - **DynamoDB Conditional Claims** (`attribute_not_exists(claimedByOrgId) AND #status = :open`) so two NGOs can never claim the same batch.
   - **Amazon Bedrock EN/HI Explainer + Deterministic Numeric Fact-Checker + Amazon Polly Audio** (`Aditi` / `Kajal` voices), falling back immediately to verified EN/HI templates on any number mismatch or throttling.
2. **Destination-First Winter Gear & Nutrition Concierge**
   - Arrival-day climate-grounded recommendations via a DynamoDB adjacency-list knowledge graph (`City -> ClimateProfile -> AgeGroup -> GarmentSKU / FabricTech / NutritionKit / HealthConstraint`) preventing overbuying for mild stops.
   - Zero-padded catalog tables (`GeneralCatalogTable`, `CitySpecificCatalogTable`, `DestinationReviewsTable`) and consistent-hash sharded keyword search (`KeywordSearchIndexTable`, e.g., searching `"bata"` resolves directly without table scans).
3. **Circular "Wear, Upgrade & Pass-It-On" Lifecycle**
   - Case-Based Reasoning (Retrieve → Reuse → Revise → Retain) in `DegradationCasesTable` using fabric type, months used, trip count, climate exposure, and private S3 proof photo inspection.
   - Strict trade-in upgrade pricing (`upgradedItemPrice >= degradedTradeInValue`) and `Cycle 0 -> Cycle 1 -> Cycle 2+` circular rental step-down with ₹30–₹40 hotel pickup & sanitization fees and quality-derived floor-price caps.
4. **Fog-Synced Delivery, Highway Safety & 24/7 Support**
   - Auto-shifts hotel delivery and pickup slots during `< 50m` visibility fog delays on NH-27 and Yamuna Expressway.
   - Atomic same-zone return-to-order matching (`ZONE#<cityZone>#SKU#<skuId>`) bypassing warehouse detours.
   - Persistent Large-Text / High-Contrast accessibility mode (`Fraunces`, `Plus Jakarta Sans`, `Noto Sans Devanagari`) and a 24/7 Human Support & SOS drawer.

---

## LIVE vs REPLAY Data Matrix

Every card in the UI displays an explicit **`LIVE`** or **`REPLAY`** badge.

| Capability | `LIVE` Mode | `REPLAY` Fallback (Offline / Local Dev) |
| --- | --- | --- |
| City weather & arrival forecast (Gorakhpur, New Delhi, Manali, etc.) | Keyless [Open-Meteo Forecast API](https://api.open-meteo.com/v1/forecast) (5-min cache) | Labeled North India winter replay fixtures |
| Arbitrary city geocoding | Keyless [Open-Meteo Geocoding API](https://geocoding-api.open-meteo.com/v1/search) | Fallback to New Delhi winter profile |
| Highway corridor visibility (`NH-27`, `Yamuna Expressway`) | Keyless Open-Meteo live visibility + temperature | Labeled `< 50m` winter fog fixture |
| Food batches, catalog, reviews, search, CBR cases, graph edges | AWS DynamoDB (`FOGSHIELD_USE_AWS=true`) | In-memory DynamoDB-compatible store seeded on startup |
| Cedar food-safety guardrails | Amazon Verified Permissions (`VERIFIED_PERMISSIONS_POLICY_STORE_ID`) | Exact deterministic local Cedar evaluator (`services/bhojguard/cedar_eval.py`) |
| EN/HI plain-language summaries & audio | Amazon Bedrock + numeric fact-checker + Amazon Polly | Verified EN/HI templates + browser SpeechSynthesis |
| Proof photo uploads | Strictly private S3 bucket via presigned PUT/GET URLs | Local mock upload route (`/api/circular/mock-s3-upload`) |

---

## Estimated AWS Cost per Festive Event (INR)

All resources are serverless pay-per-request in a single CDK stack (`VastraBhojGuardStack`, configured for `ap-southeast-1`, with zero `reservedConcurrentExecutions` and strictly private S3 buckets). Assuming a typical wedding / festive event (10 food batches evaluated, 25 NGO/family lookups, 3 circular gear rentals, 1 photo upload, 10 fog checks):

| AWS Service | Usage per Event | Est. Cost (USD) | Est. Cost (₹ at ₹85/$) |
| --- | --- | ---: | ---: |
| AWS Lambda (Python + Node.js) | ~60 invocations (< 512 MB) | $0.0001 | ₹0.01 |
| Amazon DynamoDB (On-Demand) | ~200 reads, ~60 writes | $0.0001 | ₹0.01 |
| AWS Step Functions (Standard) | 10 executions × 3 transitions | $0.0008 | ₹0.07 |
| Amazon Verified Permissions | ~20 `IsAuthorized` checks | $0.0030 | ₹0.26 |
| Amazon Bedrock (EN/HI summary) | ~10 calls (~600 tokens each) | $0.0250 | ₹2.13 |
| Amazon Polly (Neural/Standard) | ~10 short audio clips (~2,500 chars) | $0.0400 | ₹3.40 |
| Amazon S3 + API Gateway + SQS | 1 photo + ~60 HTTP/WS calls | $0.0002 | ₹0.02 |
| **Total per Festive Event** | | **~$0.069** | **~₹5.90** |

*Frontend hosting on AWS Amplify Basic plan has a generous free tier for static/SSR Next.js traffic.*

---

## Running Locally & Verification Receipts

```bash
# 1. Install dependencies & run TypeScript typecheck + Node repository/engine tests (11/11)
npm ci
npm run typecheck
npm test

# 2. Run 124 Python BhojGuard Danger Zone + Cedar boundary tests
PYTHONPATH=. uv run --with pytest pytest tests/bhojguard/test_engine_and_cedar.py -q

# 3. Synthesize single unified AWS CDK stack (VastraBhojGuardStack -> ap-southeast-1)
npm run build
npm run cdk:synth

# 4. Build & run Next.js frontend
npm run build:next
npm run dev
```

---

## Honest Limitations

1. **Ambient vs. Core Food Temperature:** BhojGuard models cumulative exposure using live ambient air temperature and container depth (`SHALLOW` / `MEDIUM` / `DEEP`). It cannot replace a calibrated probe thermometer when food was held in an insulated hotbox or partially chilled.
2. **Open-Meteo Visibility Resolution:** Open-Meteo provides model-derived corridor visibility at kilometer grid resolution; localized sudden fog banks (`< 50m`) still rely on crowd-reported corridor hazards.
3. **Zero-Login Demo & Cognito:** Landing page `/` is intentionally open with zero login for immediate caterer/family use. Full Cognito Google OAuth and email OTP require configuring `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` and deploying `VastraBhojGuardStack`.
4. **Offline Mode:** When `FOGSHIELD_USE_AWS` is unset, DynamoDB state uses an in-memory store that resets on server restart (clearly labeled in API responses).
