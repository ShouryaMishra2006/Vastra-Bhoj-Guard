# FogShield & Circular Winter Travel Concierge — Architecture Blueprint

## A. Heuristic ETA Scoring Engine (Pure TypeScript inside AWS Lambda)

Triggered on-demand (PNR update / user refresh) and periodically via **EventBridge → SQS / AsyncJob** for active journeys. Implemented in pure TypeScript (`src/server/engines/heuristic-eta/`) with zero external runtime dependencies and tunable defaults in `src/server/engines/config/fog-eta-config.json`.

### 1. Shared Logistic Decay & Low-Network Staleness Decay

For any live safety input $x$ where higher values mean safer conditions:

$$\phi(x, \phi_{\min}, x_0, k) = \phi_{\min} + \frac{1 - \phi_{\min}}{1 + \exp\big(-\text{clamp}(k \cdot (x - x_0), -60, 60)\big)}$$

When a train is in a low-network zone with staleness age $\Delta\tau = \max(0, t_{\text{now}} - t_{\text{fetched}})$ (minutes), each missing or stale live input $x_i \in \{V_i, h_i, T_i, T_{\text{dew},i}\}$ blends between its last verified reading $x_{\text{last}}$ and its cached forecast or seasonal prior $x_{\text{prior}}$ using exponential freshness $\alpha_x(\Delta\tau) = \exp(-\lambda_x \Delta\tau)$:

$$\hat{x} = \alpha_x(\Delta\tau)\, x_{\text{last}} + \big(1 - \alpha_x(\Delta\tau)\big)\, x_{\text{prior}}$$

Default staleness decay rates (configured in `fog-eta-config.json`):
- $\lambda_{\text{live}} = 0.14\text{ min}^{-1}$ (~5 min half-life) for live observed speed
- $\lambda_{\text{headway}} = 0.10\text{ min}^{-1}$ (~7 min half-life) for headway gap ahead
- $\lambda_{\text{vis}} = 0.03\text{ min}^{-1}$ (~23 min half-life) for visibility distance
- $\lambda_{\text{temp}} = 0.015\text{ min}^{-1}$ (~46 min half-life) for air temperature and dew point

Distance-based live speed blend weight $w_{\text{live}}(d_{\text{ahead}})$ equals `0.70` when $d_{\text{ahead}} \le 50\text{ km}$, decays linearly from `0.70` to `0.30` across $50 < d_{\text{ahead}} < 100\text{ km}$, and equals `0.30` when $d_{\text{ahead}} \ge 100\text{ km}$, scaled by live freshness:

$$w_{\text{live,eff}} = w_{\text{live}}(d_{\text{ahead}}) \cdot \exp(-\lambda_{\text{live}} \Delta\tau)$$

### 2. Segment Inputs & Six-Factor Effective Speed

Remaining distance $D_{\text{rem}}$ is partitioned into $N$ sequential segments $s_i$ (keeping segment length $d_i$ in km distinct from sight distance $\hat{V}_i$ in meters):
1. **Visibility decay**: $\phi_{\text{vis}} = \phi(\hat{V}_i, 0.15, 75, 0.045)$ (~0.358 at 50 m, ~0.231 at 25 m, ~1.000 at 500 m).
2. **Open village & cattle crossing factor**: $f_{\text{village}} = 1.0 - 0.30 \cdot \text{clamp}(u_i, 0, 1) \in [0.70, 1.00]$.
3. **Signal type factor**: $f_{\text{sigtype}} = \text{hasKavach} ? 1.00 : 0.90$.
4. **Red-signal & headway decay**: $\phi_{\text{red}} = (\text{isFinalApproach} \land C_{\text{junction}} > 0) ? 1.00 : \phi(\hat{h}_i, 0.15, 2.5, 1.2)$ (skipping the final 5 km approach when $C_{\text{junction}} > 0$).
5. **Wet & frosty rail decay**: if $\hat{T}_i \le 2^\circ\text{C}$ and $\Delta T_{\text{dew},i} \le 2^\circ\text{C}$, force $\phi_{\text{wet}} = 0.80$ (frost override); otherwise $\phi_{\text{wet}} = \phi(\Delta T_{\text{dew},i}, 0.80, 2.0, 1.5)$.
6. **Cold-weather rail stress decay**: $T_{\text{adj},i} = (\Delta T_{\text{drop},i} \ge 12) ? \hat{T}_i - 2 : \hat{T}_i$, then $\phi_{\text{cold}} = \phi(T_{\text{adj},i}, 0.85, 6.0, 0.6)$.

Combined multiplier and clamped effective speed:

$$M_i = \phi_{\text{vis}} \cdot f_{\text{village}} \cdot f_{\text{sigtype}} \cdot \phi_{\text{red}} \cdot \phi_{\text{wet}} \cdot \phi_{\text{cold}}$$
$$v_{i,\text{eff}} = \min\!\Big(v_{\text{cap},i},\; \max\!\big(v_{\text{min},i},\; (w_{\text{live,eff}} v_{i,\text{live}} + (1 - w_{\text{live,eff}}) v_{i,0}) \cdot M_i\big)\Big)$$

### 3. Segment Travel Time, Suffix-Sum Caching & Predicted Arrival

Mandatory stop waits are separated from moving speed ($w_{\text{stop},i} = \text{isNight} ? 2/60 : 1/60$ hours per red signal):

$$\text{ETA}_{\text{pred}} = t_{\text{now}} + \sum_{i=1}^{N}\left(\frac{d_i}{v_{i,\text{eff}}} + n_{\text{red},i} \cdot w_{\text{stop},i}\right) + w_{\text{delay}} \cdot \Delta_{\text{reported}} + w_{\text{junc}} \cdot C_{\text{junction}} + B_{\text{hazard}}$$

On every Lambda tick, segments inside $< 50\text{ km}$ ahead are recomputed live while downstream segments ($\ge 50\text{ km}$) are served in $O(1)$ from `SuffixSumEtaCache`, invalidated only when hourly forecast tiles refresh or a segment crosses the $50\text{ km}$ threshold.

### 4. Transfer Buffer State Machine (With Asymmetric Hysteresis)

$$\text{Buffer}_{\text{eff}} = \text{ScheduledDeparture}_{k+1} - \text{ETA}_{\text{pred},k} - T_{\text{walk/transfer}}$$

- **`SAFE`**: $\ge 45\text{ min}$ (train→train) or $\ge 30\text{ min}$ (train→cab). Recovering from `AT_RISK` or `BROKEN` requires a $+5\text{ min}$ margin (`50 min` train→train, `35 min` train→cab).
- **`AT_RISK`**: $15 \le \text{Buffer}_{\text{eff}} < \text{safeThreshold}$. Alerts only after `2` consecutive evaluations (`3` when `offlineAgeMin > 10`) or $\ge 5\text{ min}$ worsening beyond the boundary.
- **`BROKEN`**: $\text{Buffer}_{\text{eff}} < 15$ (or missed departure). Transitions and alerts immediately without hysteresis wait, triggering alternate train/cab lookup and auto-shifting destination delivery/pickup slots.
