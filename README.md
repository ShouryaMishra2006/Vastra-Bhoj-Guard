# Vastra-Bhoj-Guard

> **"Winter air isn't a fridge — 4°C to 60°C is still the Danger Zone."**

**Vastra-Bhoj-Guard** is a festive winter travel, wedding (*shaadi*) food-safety, and circular winter-wear companion for North India (Gorakhpur, New Delhi, Manali, Shimla, and winter corridors such as NH-27 and the Yamuna Expressway).

Built with **Next.js 15 (App Router) + TypeScript + Python 3.12 + AWS CDK (Single Stack)**.

---

## System Architecture

```mermaid
flowchart TB
  subgraph CLIENT["Vastra-Bhoj-Guard Web App (Next.js 15 SSR · AWS Amplify Hosting · ap-southeast-1)"]
    direction LR
    UI1["Food Safety Studio\nLive Weather · Hindi/EN Voice\nBig Text · Zero Sign-In"]
    UI2["Wear & Pass It On\n5-Point Photo Check\nCycle 0→1→2+ Rental"]
    UI3["Packing & Catalog\nAnti-Overbuy Concierge\nPast-Traveler Reviews"]
    UI4["Fog Care · My Trips · SOS\nLive Rider Chat\nOne-Tap Family SOS"]
  end

  subgraph EDGE["Real-Time Data & AWS API Layer (Single CDK Stack: VastraBhojGuardStack)"]
    direction LR
    METEO["Open-Meteo Live API\nCity Temp & Highway Visibility"]
    HTTP["API Gateway HTTP API\n/bhojguard/*"]
    WSS["API Gateway WebSocket\nwss://.../prod (Live Fog Sync)"]
    SSR["Amplify SSR Compute Role\nNext.js Route Handlers"]
  end

  subgraph ENGINES["Deterministic AI & Science Core (LLMs Narrate Only — Never Decide Safety)"]
    direction LR
    E1["FSSAI / FSANZ / FDA / USDA\n+ Ratkowsky Growth Math\n+ Cedar-Parity Hard Blocks\n(e.g. Rice Toxin Lock)"]
    E2["Case-Based Reasoning (CBR)\nRetrieve→Reuse→Revise→Retain\n90-Case ISO 12947 Benchmark\nLOOCV MAE 3.3% · 98.9% ±10%"]
    E3["3-Hop Graph Advanced RAG\nCity→Climate→Age→Health\nAnti-Overbuy Guardrails +\nSharded Inverted Search"]
  end

  subgraph AWS["Serverless AWS State, Async & Storage (ap-southeast-1)"]
    direction LR
    SFN["AWS Step Functions\nZero-Cost Wait Timer\nAuto-Compost on Expiry"]
    DDB["14 DynamoDB Tables\nOCC Version Locks · TTL\nIdempotency · Reviews"]
    S3["Amazon S3\nPrivate Presigned\nCoat Proof Photos"]
    SQS["3 Amazon SQS Queues\nFamily SOS · Invites\nNGO Food Claims"]
    AI["Amazon Bedrock Nova Lite\n& Polly (Graceful Free-Tier\nFallback + Fact-Check)"]
  end

  CLIENT --> SSR
  CLIENT --> WSS
  SSR --> METEO
  SSR --> HTTP
  HTTP --> E1
  SSR --> E2
  SSR --> E3
  E1 --> SFN
  E1 --> DDB
  E1 --> AI
  E2 --> DDB
  E2 --> S3
  E3 --> DDB
  E3 --> AI
  WSS --> DDB
  SSR --> SQS
```

---

## Why It's Hard — Engineering Depth

1. **Deterministic Safety Science + Hard Policy Guardrails (Never Trusting LLMs With Safety):**
   - Food safety is computed deterministically using published **FSSAI / FSANZ / FDA Food Code §3-501.19 & §3-501.15**, **USDA FSIS `>32°C` 1-Hour Rule**, and **Ratkowsky (1982) / ComBase** *Bacillus cereus* growth curves.
   - Four Cedar guardrails enforce non-negotiable safety locks (e.g., `forbid-reheat-risky-rice` blocks reheating unsafe cooked rice because heat cannot destroy heat-stable toxins; `forbid-donate-expired-batch` locks expired food to compost). Bedrock/Polly only narrate verified numbers and pass a deterministic numeric fact-check.
2. **Zero-Idle Cost Optimization & Concurrency Safety:**
   - **Step Functions `waitForTaskToken`** pauses unclaimed food batches for their exact remaining safe seconds at **$0 idle compute**, then atomically transitions them to `COMPOST_BIOGAS` on `States.Timeout`.
   - **14 DynamoDB On-Demand tables** use **Optimistic Concurrency Control (OCC)** and **idempotency locks** so two NGOs can never double-claim a batch and two travelers can never double-book a circular coat, while **DynamoDB TTL** auto-cleans expired fog hazards.
   - All regional resources run in one region (`ap-southeast-1`), eliminating cross-region data transfer and keeping full festive-event cost at **~$0.069 (~₹5.90)**.
3. **Validated Case-Based Reasoning (CBR) & 3-Hop Graph Advanced RAG (Not Arbitrary Numbers):**
   - Circular garment pricing retrieves the 3 nearest **ISO 12947 / Worn Wear / Decathlon** calibrated cases (`DegradationCasesTable`, 90 cases) and passes Leave-One-Out Cross-Validation at **3.3% MAE / 4.0% RMSE / 98.9% within ±10%**, beating a naive linear baseline (`8.48% MAE`) by **>2.5×**, with strict monotonicity and Retain-loop convergence proofs.
   - The Packing Concierge traverses a **3-hop DynamoDB adjacency graph** (`City → Climate → Age → HealthConstraint`) to match gear/nutrition and actively suppress heavy items for mild destinations, paired with **consistent-hash sharded inverted keyword search** (zero table scans).
4. **166 Automated Tests & Honest Cloud Fallbacks:**
   - **15 Node.js tests** (CBR LOOCV, monotonicity, Graph RAG, sharded search, OCC, idempotency, atomic local rerouting) + **151 Python tests** (food-safety boundaries, Ratkowsky/ComBase parity, Cedar policy matrix, live AWS SDK contract wiring).
   - On AWS Free Tier accounts where Verified Permissions or Bedrock require activation, the stack automatically runs deterministic in-Lambda Cedar parity and verified EN/HI templates while keeping DynamoDB, Step Functions, API Gateway HTTP/WebSocket, S3 presigned uploads, SQS, Polly, and Amplify SSR 100% live.

---

## Four Connected Pillars

1. **BhojGuard — Festive Wedding & Holiday Food-Safety Window**
   - Deterministic pure-Python food-safety engine (`services/bhojguard/engine.py`) grounded in citable standards:
     - **FSANZ / FDA Food Code §3-501.19 (2-Hour / 4-Hour Rule)** in the `4°C–60°C` Danger Zone (`0–2 hrs` safe to donate, `2–4 hrs` immediate reheat only, `>= 4 hrs` discard/compost).
     - **USDA FSIS Hot-Weather 1-Hour Rule (`> 32°C / 90°F`)**: doubles Danger Zone exposure rate (`2.0×`), halving safe windows in warm conditions; `< 4°C` (cold-held) and `> 60°C` (hot-held) accrue `0.0×` Danger Zone time.
     - **FDA Food Code §3-501.15 Shallow-Pan Cooling Penalty**: `0 min` for shallow trays (`<= 5 cm`), `+15 min` for medium dishes (`5–10 cm`), and `+30 min` for deep vessels (`> 10 cm` degchi/handi) when in the Danger Zone.
     - **Ratkowsky (1982) / USDA ComBase (*Bacillus cereus*) Predictive Microbiology**: reports continuous growth rate ($\mu$), doubling time, and estimated bacterial generations alongside the hard regulatory verdict.
   - Enforces the heat-stable *Bacillus cereus* toxin guard for cooked rice (never allows reheating once past safe limits).
   - **4 Cedar authorization guardrails** (`policies/bhojguard.cedar`, deployed to **Amazon Verified Permissions** by default; set `ENABLE_AVP=false` in accounts where Verified Permissions is not yet subscribed to enforce the identical policies through the in-Lambda Cedar parity evaluator):
     1. `forbid-donate-expired-batch`
     2. `forbid-reheat-risky-rice`
     3. `forbid-borderline-to-vulnerable-shelter` (protects elder homes and orphanages)
     4. `forbid-claim-without-valid-eta` (`pickupEtaMinutes <= remainingSafeMinutes`)
   - **AWS Step Functions (`waitForTaskToken`)** with dynamic timeout (`$.remainingSafeSeconds`) catching `States.Timeout` and auto-routing unclaimed batches to `COMPOST_BIOGAS`.
   - **DynamoDB Conditional Claims** (`attribute_not_exists(claimedByOrgId) AND #status = :open`) so two NGOs can never claim the same batch.
   - **Live AWS execution loop (single stack `VastraBhojGuardStack`)**:
     - `BhojGuardEvaluateFn` persists the batch in `FoodBatchesTable` and starts **AWS Step Functions `waitForTaskToken`** (dynamic `$.remainingSafeSeconds` timeout, or a 5–60s `demoTimeoutSeconds` demo timeout) and returns an **Execution Receipt** (`executionArn`, region, measured latency, Bedrock/Polly sources).
     - `BhojGuardTokenRecorderFn` consumes the claim queue (SQS), persists `taskToken` onto the batch row, and lets `BhojGuardClaimFn` enforce **Amazon Verified Permissions** (or the identical in-Lambda Cedar parity evaluator when `ENABLE_AVP=false`) Cedar policies, run the **DynamoDB conditional claim** (`attribute_not_exists(claimedByOrgId) AND #status = :open`), and call `SendTaskSuccess`.
     - When the countdown expires unclaimed, Step Functions `Catch(States.Timeout)` invokes `BhojGuardTimeoutFn`, which atomically routes the batch to `COMPOST_BIOGAS` (`attribute_not_exists(claimedByOrgId)` guard) and updates `GSI1_PK`/`GSI1_SK`.
     - `GET /bhojguard/batch/{batchId}` (proxied by `/api/bhojguard?batchId=...`) returns live `OPEN` / `CLAIMED` / `COMPOST_BIOGAS` status for the UI receipt strip.
   - **Amazon Bedrock (`apac.amazon.nova-lite-v1:0` cross-region inference profile, Converse API) EN/HI Explainer + Deterministic Numeric Fact-Checker + SHA-256 S3-Cached Amazon Polly Audio** (`Aditi` / `Kajal` voices, 15-minute presigned URLs under `polly-cache/`), falling back immediately to verified EN/HI templates + browser SpeechSynthesis on any number mismatch, throttling, or offline execution.
2. **Destination-First Winter Gear & Nutrition Concierge**
   - Arrival-day climate-grounded recommendations via a DynamoDB adjacency-list knowledge graph (`City -> ClimateProfile -> AgeGroup -> GarmentSKU / FabricTech / NutritionKit / HealthConstraint`) preventing overbuying for mild stops.
   - Zero-padded catalog tables (`GeneralCatalogTable`, `CitySpecificCatalogTable`, `DestinationReviewsTable`) and consistent-hash sharded keyword search (`KeywordSearchIndexTable`, e.g., searching `"bata"` resolves directly without table scans).
3. **Circular "Wear, Upgrade & Pass-It-On" Lifecycle**
   - Case-Based Reasoning (Retrieve → Reuse → Revise → Retain) in `DegradationCasesTable` using fabric type, months used, trip count, climate exposure, and private S3 proof photo inspection.
   - **90-case garment resale benchmark** (`data/garment_degradation_benchmark.json`, calibrated across 5 fabric types: `DOWN_800`, `HARDSHELL_GORE`, `SYNTHETIC_PRIMALOFT`, `WOOL_MERINO`, `THERMAL_FLEECE` against Patagonia Worn Wear, REI Re/Supply, Decathlon Second Life, WRAP UK, ISO 12947 Martindale and IDFB fill-power retention tiers).
   - **Validated CBR** (`topK=3`, weights `0.50 / 0.25 / 0.15 / 0.10`): Leave-One-Out Cross-Validation **MAE 0.0333, RMSE 0.0400, 98.9% within ±10%** vs naive linear baseline **MAE 0.0848**, plus strict monotonicity, Retain-loop convergence and Strict Upgrade Rule tests (`tests/engines/cbr-validation.test.ts`).
   - **Vision 5-defect photo inspection** (`src/server/engines/vision-inspection/index.ts`): 5 boolean observable defects (pilling/loft flattening −14%, seam abrasion −16%, zipper/snap failure −22%, insulation clumping/water staining −32%, tear/hole −32%), deterministic Bedrock Vision Converse hook (`apac.amazon.nova-lite-v1:0` inference profile) when `FOGSHIELD_USE_AWS=true`, non-garment rejection, and **provisional trade-in credit with explicit ±4% uncertainty** finalized at store inspection.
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
| City weather & arrival forecast (Gorakhpur, New Delhi, Manali, etc.) | Keyless [Open-Meteo Forecast API](https://api.open-meteo.com/v1/forecast) (5-min cache) | Labeled **Historical Archive** replay of 5 real Open-Meteo ERA5 reanalysis nights (`data/north_india_winter_history.json`, e.g. Jaipur 2024-11-01 32.5°C, Manali 2024-12-28 2.6°C, Gorakhpur 2024-12-18 13.2°C, New Delhi 2024-12-24 13.8°C, Lucknow 2025-12-20 14.3°C) with one-click replay presets and source URLs |
| Arbitrary city geocoding | Keyless [Open-Meteo Geocoding API](https://geocoding-api.open-meteo.com/v1/search) | Fallback to New Delhi winter profile |
| Highway corridor visibility (`NH-27`, `Yamuna Expressway`) | Keyless Open-Meteo live visibility + temperature | Labeled `< 50m` winter fog fixture |
| Food batches, catalog, reviews, search, CBR cases, graph edges, family groups, fog hazards, personal trips | AWS DynamoDB from the Python/Node Lambdas **and** the Amplify SSR runtime (`AmplifySsrComputeRole`, `FOGSHIELD_USE_AWS=true`) | In-memory DynamoDB-compatible store seeded on startup |
| BhojGuard evaluation, claims & timeout | Live HTTP API -> Python Lambda + Step Functions `waitForTaskToken` + DynamoDB conditional claims + `GET /bhojguard/batch/{batchId}` | Exact deterministic local TS engine + local OCC repository; UI labels **LIVE AWS EXECUTION RECEIPT** vs **LOCAL DETERMINISTIC REPLAY** |
| Cedar food-safety guardrails | Amazon Verified Permissions (`VERIFIED_PERMISSIONS_POLICY_STORE_ID`); with `ENABLE_AVP=false`, the exact in-Lambda Cedar parity evaluator (`LOCAL_CEDAR_ENGINE`) | Exact deterministic local Cedar evaluator (`services/bhojguard/cedar_eval.py`) |
| EN/HI plain-language summaries & audio | Amazon Bedrock Converse (with deterministic numeric fact-checker; falls back to verified templates if the AWS account is pending Bedrock access) + SHA-256 S3-cached Amazon Polly presigned MP3 | Verified EN/HI templates + browser SpeechSynthesis |
| Family invites & corridor SOS alerts | Amazon SQS (`vastrabhoj-family-invites`, `vastrabhoj-family-alerts`) from Lambdas and SSR (`mode: AWS_SQS`) | In-process `LOCAL_BUFFER` |
| Proof photo uploads | Strictly private S3 bucket via presigned PUT/GET URLs | Local mock upload route (`/api/circular/mock-s3-upload`) |

---

## Live Deployment Verified (`ap-southeast-1`)

- **Frontend (AWS Amplify Hosting, `WEB_COMPUTE`):** https://main.d1w44cj1zrq153.amplifyapp.com
- **BhojGuard HTTP API (API Gateway HTTP API -> Python 3.12 Lambdas):** https://7a0w02uxs3.execute-api.ap-southeast-1.amazonaws.com
- **Fog Care WebSocket API (API Gateway WebSocket):** `wss://qvd3sr9csc.execute-api.ap-southeast-1.amazonaws.com/prod`
- **Single CDK stack:** `VastraBhojGuardStack` (`ap-southeast-1`, account `029465353899`); endpoint record in `data/deployed_live_endpoints.json`.
- **Measured live results & AWS Console receipts (`2026-12-19` – `2026-12-20`):**
  - **Amplify Hosting CI/CD:** App `d1w44cj1zrq153` Job **11** (`BUILD / DEPLOY / VERIFY: SUCCEED`); all 8 routes return HTTP `200`.
  - **Live API Latency:** `GET /api/catalog?mode=city&cityId=MANALI` in **530 ms** (`10` items, `3` live DynamoDB reviews); `POST /api/bhojguard` (`COOKED_RICE`, `4.5h`, `DEEP`) returned `verdict=COMPOST_ONLY`, `awsMode=LIVE_AWS`, Lambda **856 ms – 1,969 ms** warm (`2.81 s` end-to-end through Amplify SSR).
  - **Live CloudWatch Lambda Metrics (`/aws/lambda/VastraBhojGuardStack-BhojGuardEvaluateFn*`, `2026-12-20 12:34:13Z`):** Python `3.12`, **Init Duration: `143.44 ms`**, **Memory Size: `256 MB`**, **Max Memory Used: `98 MB`** across 8 active Lambda log groups.
  - **Live Step Functions (`BhojGuardSafetyWindowStateMachine410E65FB-kOeU3SAnh9yV`):** 5 active `RUNNING` executions waiting at zero idle compute, plus verified 5-second `waitForTaskToken` timeout (`AMPLIFY-LIVE-TIMEOUT-3-3543d937`) transitioning `TaskTimedOut` → `SUCCEEDED` in **8.22 s** and writing `COMPOST_BIOGAS` (`remainingSafeMinutes: 0`) to DynamoDB.
  - **Live DynamoDB Active Tables (`ap-southeast-1`):** `FoodBatches` (`6` items), `DegradationCases` (`90` calibrated cases), `KnowledgeGraph` (`101` nodes/edges), `DestinationReviews` (`3` traveler reviews) — all `ACTIVE` on-demand.
  - **DynamoDB conditional claim:** first claim returned `200 CLAIMED` with Cedar `ALLOW` (`permit-safe-food-actions`); second claim by a different NGO returned **`409`** (`DynamoDB ConditionalCheckFailedException`) — double-claim is impossible.
  - **Cedar deny guardrail:** expired-batch `donate` returned **`403`** with `forbid-donate-expired-batch` — expired batches can only be composted/bio-gasified.
  - **Amazon Polly + S3 cache:** live EN (`Kajal`) and HI (`Aditi`) audio synthesized, SHA-256 cached under `polly-cache/` in the strictly private proof bucket (block public access all enabled, TLS-only bucket policy), served through 15-minute presigned URLs (`cacheHit: true` on repeat evaluations).
  - **Amplify SSR secondary features (live AWS):** Amplify Hosting `computeRoleArn` is wired to `AmplifySsrComputeRole`, and `amplify.yml` writes the non-secret runtime vars into `.env.production` before `next build` (with committed table/queue/bucket/WebSocket fallbacks in `data/deployed_live_endpoints.json`). Catalog, circular trade-in/CBR, family, fog-mode, and personal-space routes read/write live DynamoDB, publish SQS (`AWS_SQS`), and issue private-S3 presigned uploads (`isMocked: false`) instead of the in-memory fallback. Verified against the deployed tables: catalog review row persisted, hazard row persisted, family-alert queue depth `1`, presigned PUT `200` and `HeadObject` `64` bytes.
- **Free-tier deployment notes:** This new AWS account is on the **Free Tier** plan. **Amazon Verified Permissions** returned `AccessDeniedException` ("needs a subscription for the service") and **Amazon Bedrock** returned `ValidationException` / `authorizationStatus: NOT_AUTHORIZED`; `PutUseCaseForModelAccess` also returned "Your account is not authorized... Please create a support case". The deployed stack therefore uses `ENABLE_AVP=false`, enforcing the identical 4 Cedar policies through the in-Lambda parity evaluator (`LOCAL_CEDAR_ENGINE`), and Bedrock falls back deterministically to verified EN/HI templates (`TEMPLATE_FALLBACK`, `fact_check_passed: true`). Both Amazon Polly voices and the S3 cache are live, and secondary features are live on DynamoDB/SQS/S3. The Node/SSR Bedrock clients now use the Converse API with the `apac.amazon.nova-lite-v1:0` cross-region inference profile; in an account with AVP + Bedrock access, the default `ENABLE_AVP=true` deploys the Verified Permissions policy store/policies and the already-granted Nova Lite Converse path activates without code changes.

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

## Real Datasets & Validation Proofs

| Proof | Dataset / Source | Result | Test |
| --- | --- | --- | --- |
| Winter wedding-night archive | Open-Meteo Historical Weather Archive API (ERA5 / IFS reanalysis), 5 North-India city nights | Reproducible temperatures from `2.6°C` (Manali) to `32.5°C` (Jaipur), including `> 32°C` USDA `2.0×` trigger | `scripts/fetch-winter-archive.mjs`, `data/north_india_winter_history.json` |
| Garment degradation CBR | 90 calibrated resale cases across 5 fabric types | LOOCV **MAE 0.0333**, **RMSE 0.0400**, **98.9% within ±10%** (naive linear MAE 0.0848) | `tests/engines/cbr-validation.test.ts` |
| Microbiological growth curve | Ratkowsky (1982) / USDA ComBase *Bacillus cereus* growth metrics | Python–TypeScript parity across `2°C`–`65°C`, including zero growth below `4°C` / above `50°C` optima cutoffs | `tests/bhojguard/test_combase_parity.py` |
| Regulatory food-safety engine | FSANZ/FDA 2h/4h, USDA `>32°C` 1h, FDA §3-501.15 depth penalties, 4 Cedar policies | Boundary-by-boundary matrix + local vs live handler tests | `tests/bhojguard/test_engine_and_cedar.py`, `test_live_wiring.py` |
| Live AWS wiring | Step Functions token queue, DynamoDB conditional claim & timeout, Bedrock fact-checker, Polly S3 cache | Mocked AWS SDK contract tests | `tests/bhojguard/test_live_wiring.py` |
| Vision photo inspection | 5 observable defect booleans + filename/non-garment guard | Deterministic score + non-garment rejection | `tests/engines/cbr-validation.test.ts` |

---

## Running Locally & Verification Receipts

```bash
# 1. Install dependencies & run TypeScript typecheck + Node engine/repository/LOOCV tests (15/15)
npm ci
npm run typecheck
npm test

# 2. Run 151 Python BhojGuard boundary + ComBase parity + live AWS wiring tests
PYTHONPATH=. uv run --with pytest pytest tests/bhojguard -q

# 3. Synthesize single unified AWS CDK stack (VastraBhojGuardStack -> ap-southeast-1)
npm run build
npm run cdk:synth

# 4. Build & run Next.js frontend
npm run build:next
npm run dev
```

> **Amplify SSR + Free-tier account note:** Deploy with `$env:ENABLE_AVP='false'` when Amazon Verified Permissions is not subscribed; the stack then uses the identical in-Lambda Cedar parity evaluator. The stack also creates `AmplifySsrComputeRole` (trusted by `amplify.amazonaws.com` / `amplifygen3.amazonaws.com`) with least-privilege DynamoDB, S3 presign, SQS, and Bedrock permissions; attach it to the Amplify app with `aws amplify update-app --compute-role-arn <role-arn>`. Amplify Hosting does not expose app/branch env vars to Next.js SSR route handlers by default, so `amplify.yml` writes the non-secret runtime vars into `.env.production` before `npm run build:next`, and `data/deployed_live_endpoints.json` provides committed table/queue/bucket/region fallbacks. Set `FOGSHIELD_USE_AWS=true` on the Amplify app/branch and seed the tables with `npm run seed` (region + credentials in env) before first use.

---

## Honest Limitations

1. **Ambient vs. Core Food Temperature:** BhojGuard models cumulative exposure using live ambient air temperature and container depth (`SHALLOW` / `MEDIUM` / `DEEP`). It cannot replace a calibrated probe thermometer when food was held in an insulated hotbox or partially chilled.
2. **Open-Meteo Visibility Resolution:** Open-Meteo provides model-derived corridor visibility at kilometer grid resolution; localized sudden fog banks (`< 50m`) still rely on crowd-reported corridor hazards.
3. **Zero-Login Demo & Cognito:** Landing page `/` is intentionally open with zero login for immediate caterer/family use. Full Cognito Google OAuth and email OTP require configuring `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` and deploying `VastraBhojGuardStack`.
4. **Offline Mode:** When `FOGSHIELD_USE_AWS=false` (or unset during local `next dev`), DynamoDB state uses an in-memory store that resets on server restart (clearly labeled in API responses). Production Amplify SSR defaults to live AWS using the committed deployment config.
5. **Provisional Photo-Based Trade-In Quotes:** Vision credit is an estimate derived from 5 photo-observable defects and the closest 3 benchmark cases, with an explicit **±4% uncertainty note**. It is provisional until a store inspection verifies hidden wear (waterproofing delamination, down clumping inside baffles, odour/sanitization grade). Bedrock multimodal inspection requires the AWS account's Bedrock authorization (currently pending verification); until then photo inspection falls back to the deterministic checklist/filename guard.
6. **Historical Archive vs Live Weather:** The 5 replay nights are real reanalysis records, not live forecasts; live cards always show the Open-Meteo retrieval timestamp and are labeled `LIVE` or `HISTORICAL ARCHIVE`.
