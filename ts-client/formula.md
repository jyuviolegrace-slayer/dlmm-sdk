# Meteora DLMM Formula Cheat-Sheet

This note distills the math and helper logic that the TypeScript SDK uses for pricing, liquidity accounting, strategy sizing, and position health. File & line references point to the current sources inside `ts-client/src/dlmm`.

---

## Pool-Level Questions

### 1. What is the “current price” of a DLMM pool?

Every DLMM pair tracks an **active bin** (`lbPair.activeId`) that represents the tick currently sitting at the swap boundary. Each bin encodes a geometric price level.

1. **Bin price formula** (see [`helpers/weight.ts#L13`](./src/dlmm/helpers/weight.ts)):  
   \[
   P_{\text{bin}} = \left(1 + \frac{\text{binStep}}{10{,}000}\right)^{\text{binId}}
   \]
   where `binStep` is stored in basis points (e.g. 25 → 0.25%).
2. **Token price** adjusts for mint decimals. If token X has `dₓ` decimals and token Y has `dᵧ`, convert lamport price to UI units by:
   \[
   P_{\text{UI}} = P_{\text{bin}} \times 10^{(dₓ - dᵧ)}
   \]
3. **Implementation**: `DLMM.getActiveBin()` fetches the latest `activeId`, then `BinLiquidity.pricePerToken` already applies the decimal adjustment. To compute manually:

   ```ts
   const activeId = dlmm.lbPair.activeId;
   const binStep = dlmm.lbPair.binStep;          // integer in bps
   const base = 1 + binStep / 10_000;            // e.g. 1.0025
   const pricePerLamport = Math.pow(base, activeId);
   const price = pricePerLamport * 10 ** (dlmm.tokenX.mint.decimals - dlmm.tokenY.mint.decimals);
   ```

4. **Real-world price comparison** (e.g. JUP/SOL):
   - Decide which side is quoted. If `tokenX = JUP`, `tokenY = SOL`, the pool price outputs `JUP/SOL`. To compare with centralized feeds (usually SOL price in JUP or USD), convert accordingly:
     \[
     P_{\text{SOL/JUP}} = \frac{1}{P_{\text{JUP/SOL}}}
     \]
   - Because bins are discrete, the pool price moves in increments of `binStep`. Real-world price feeds are continuous, so expect slight divergence bounded by that step size and the liquidity layout around the active bin.

### 2. How do we compute the total liquidity of a pool?

There are two interchangeable views:

1. **Reserve view** (read from `DLMM.tokenX.amount` / `tokenY.amount`):  
   These are on-chain SPL balances in the pool vaults, i.e. the aggregate amount of each token currently deployed across all bins.  
   \[
   L_X = \text{tokenX.amount}, \quad L_Y = \text{tokenY.amount}
   \]

2. **Bin view** (sum across `BinLiquidity` instances, see [`helpers/binArray.ts`] and [`DLMM.getBins`](./src/dlmm/index.ts#L2058)):  
   Fetch all initialized bin arrays and accumulate:
   \[
   L_X = \sum_{b} \text{bin.amountX}, \qquad L_Y = \sum_{b} \text{bin.amountY}
   \]

   `bin.liquiditySupply` is the share supply inside that bin; it is *not* directly the token amount. The SDK’s `BinLiquidity.fromBin` helper converts it into token balances for you.

> **Answer:** Total pool liquidity equals the sum of token balances across all bins, which is identical to the SPL reserve balances held by the pool PDAs (modulo tiny rounding errors from ongoing swaps or transfer-fee adjustments).

When quoting TVL in USD, multiply `L_X` and `L_Y` by their market prices and sum.

### 3. Spot strategy: how does the SDK infer the SOL amount when I deposit *n* JUP?

Spot strategies aim to maintain a symmetric token exposure around the active price. The toolkit for this lives in [`helpers/weight.ts`] + [`helpers/weightToAmounts.ts`]. The conversion you are referring to is `autoFillXByWeight` (lines 396–468), which solves for “how much token X do I need given a target Y deposit and a bin range?”

Given:
- `activeId` – the current active bin.
- `binStep` – tick spacing.
- `amountY` – your JUP deposit expressed in raw units (lamports).
- `weights` – distribution over bins for the chosen strategy (spot-balanced uses equal weights).
- `amountXInActiveBin`, `amountYInActiveBin` – existing liquidity in the active bin (used when topping up an existing position).

The algorithm:

1. Split the weights into **bid-side** (bins ≤ active) and **ask-side** (bins ≥ active).  The bid side consumes token Y, the ask side consumes token X.
2. Convert ask-side weights into “weight per price”: for each bin `i ≥ activeId`, compute `wᵢ / Pᵢ`, where `Pᵢ` is that bin’s price (same formula as the pool price).
3. Sum weights:  
   \[
   W_X = \sum_{i ≥ \text{active}} \frac{w_i}{P_i}, \quad W_Y = \sum_{i ≤ \text{active}} w_i
   \]
   The active bin contributes half-and-half if both sides are empty; otherwise it rebalances so that the existing amounts stay proportional (see lines 332–366 for details).
4. Compute the proportionality constant using the token you supplied:
   \[
   k_Y = \frac{\text{amountY}}{W_Y}
   \]
5. Multiply `k_Y` by the ask-side aggregate weight to get the required token X:
   \[
   \text{requiredX} = k_Y · W_X
   \]
6. The result is floored to whole lamports and wrapped in a `BN`.

The symmetric helper `autoFillYByWeight` performs the inverse (find required Y for a given X). Both functions internally adjust for Token-2022 transfer fees via `calculateTransferFeeIncludedAmount`/`ExcludedAmount` before applying these formulas.

---

## Position-Level Questions

### 4. How do I determine whether a position is “in range”?

A position specifies `lowerBinId` and `upperBinId` (inclusive). Using the current `lbPair.activeId`:

```ts
const { lowerBinId, upperBinId } = position.positionData;
const activeId = dlmm.lbPair.activeId;
const inRange = activeId >= lowerBinId && activeId <= upperBinId;
```

- **If `inRange` is true:** the active bin lies inside the position’s span, so swaps happen against that liquidity and both tokens are typically partially deployed.
- **If the active bin is lower than `lowerBinId`:** the position is entirely on the **ask side**. All liquidity has been converted to token X (the “base” side in Meteora’s convention).
- **If the active bin is higher than `upperBinId`:** the position is entirely on the **bid side**, i.e. holding only token Y.

Additional diagnostics:
- Inspect `position.positionData.positionBinData` (populated by `DLMM.processPosition`) – the current amounts per bin will show non-zero balances only on one side when the position is out of range.
- Combine with price formula to map bins back to UI price ranges if you need human-readable ranges.

### 5. Best practices for rebalancing

Meteora ships a rich rebalancing toolkit in `helpers/rebalance/` and the `RebalanceStrategyBuilder`. A few battle-tested approaches:

1. **Rolling spot band** (default):
   - Track the pool’s `activeId`.
   - When it drifts near your `upperBinId` or `lowerBinId`, call `removeLiquidity` on the depleted side and re-add liquidity around the new center using `addLiquidityByStrategy` with a refreshed strategy range.
   - Automate with `RebalanceStrategyBuilder.balanced()` to generate the add/remove instructions while respecting bin array coverage.

2. **Just-in-time widening:**
   - Use `dlmm.quoteExtendPosition` to estimate rent + bin array cost for extending the range.
   - If the market becomes volatile, widen `minBinId/maxBinId` instead of shifting the band. `RebalancePosition` (see `helpers/rebalance/rebalancePosition.ts`) can compute the minimal set of add/remove operations to fill additional bins.

3. **Curve / Bid-Ask tilts:**
   - For directional views, switch strategy weights (e.g. `StrategyType.Curve` or `BidAsk`) when re-adding liquidity. This biases liquidity toward the side you expect activity.
   - The same `autoFillXByWeight`/`autoFillYByWeight` functions keep the deposit proportions consistent with the new weights.

4. **Fee harvesting before rebalance:**
   - Always run `dlmm.claimSwapFee` (and `claimLMReward` if applicable) before removing liquidity. The helpers in `removeLiquidity` can automate this (`shouldClaimAndClose: true`).

5. **Compute/Rent safety:**
   - For large moves, use `addLiquidityByStrategyChunkable` or `removeLiquidity`’s batched transactions to stay within compute limits.
   - Monitor `createBinArraysIfNeeded` results: if the active bin crosses into an uninitialized array, initialize it first (`initializeBinArray`).

By combining these primitives you can implement periodic rebalancing bots, volatility-responsive strategies, or fully automated range rolling.

---

**TL;DR:**
- Pool price derives directly from `activeId` and `binStep` (geometric progression).
- Pool liquidity is simply the sum of token balances across bins/reserves.
- Spot strategies solve a proportionality equation using per-bin weights; the SDK exposes `autoFillXByWeight`/`autoFillYByWeight` to do the math.
- A position is “in range” exactly when `activeId` falls between its bin bounds.
- For rebalancing, leverage the provided builders to roll ranges, widen bands, or bias liquidity, always harvesting fees beforehand and respecting compute constraints.
