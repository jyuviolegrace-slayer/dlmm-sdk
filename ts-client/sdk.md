# Meteora DLMM TypeScript SDK Deep Dive

> Location: [`ts-client/`](./) · Primary entrypoint: [`src/dlmm/index.ts`](./src/dlmm/index.ts)

This note provides a deep, implementation-focused breakdown of Meteora’s Dynamic Liquidity Market Maker (DLMM) TypeScript SDK. It is intended for engineers integrating DLMM into automation stacks (for example, Telegram bots), and mirrors the current source as of **October 2025**.

---

## 1. SDK Overview & Architecture

```
ts-client/
├── src/
│   ├── index.ts              // Public exports: DLMM class, helpers, types, constants, IDL
│   ├── dlmm/
│   │   ├── index.ts          // ~7.9k LOC – DLMM class implementation
│   │   ├── dlmm.json         // Anchor IDL for Meteora CLMM program
│   │   ├── idl.ts            // TypeScript typings generated from IDL
│   │   ├── constants/
│   │   ├── helpers/
│   │   ├── types/
│   │   └── error.ts
│   ├── examples/             // End-to-end usage snippets
│   ├── server/               // HTTP microservice for snapshots (used by market-maker service)
│   └── test/                 // Jest fixtures
└── pnpm-lock.yaml            // pnpm is the canonical package manager
```

Key artifacts:

- **`DLMM` class** (`src/dlmm/index.ts`): encapsulates on-chain pair state, builds Anchor program method calls, quotes swaps, and orchestrates bin-array management.
- **Helpers** (`src/dlmm/helpers/`): math functions, PDA derivations, strategy builders, Token-2022 support, compute-budget estimation.
- **Types** (`src/dlmm/types/index.ts`): strongly typed representations of program accounts (`LbPair`, `BinArray`, `PositionV2`, etc.), plus higher-level DTOs (`SwapQuote`, `PositionData`).
- **Constants** (`src/dlmm/constants/index.ts`): network program IDs, lamport fees (bin array, position, token account), maximums (bin arrays per position, chunk sizes).
- **IDL** (`src/dlmm/dlmm.json`): canonical Anchor IDL, consumed by Rust CLI, Python client, and this TS SDK.
- **Examples** (`src/examples/example.ts`): runnable flows covering positioning, swaps, fees, rewards.

---

## 2. Key Classes & Types

### `DLMM`

Instances are constructed with `DLMM.create(connection, lbPairPubkey, opt?)`. Internal fields:

- `pubkey: PublicKey` – PDA of the `LbPair` account.
- `program: Program<LbClmm>` – Anchor client bound to the cluster/program ID.
- `lbPair: LbPair` – decoded on-chain data (active bin, bin step, fee parameters, reserves, oracle address, activation metadata, reward config).
- `binArrayBitmapExtension: BinArrayBitmapExtensionAccount | null` – extension when bin coverage exceeds the default bitmap range.
- `tokenX`, `tokenY`, `rewards[0..1]: TokenReserve` – each includes mint info (`Mint`), reserve vault, balance, owner program (SPL vs Token-2022), and transfer-hook metas.
- `clock: Clock` – cached SYSVAR clock (needed for token-2022 fees and reward accrual).
- `opt?: Opt` – optional { `cluster`, `programId` } persisted for future transactions.

### `TokenReserve`

Defined in `src/dlmm/types/index.ts`:

```ts
interface TokenReserve {
  publicKey: PublicKey;   // mint
  reserve: PublicKey;     // vault
  mint: Mint;             // parsed SPL mint
  amount: bigint;         // vault balance
  owner: PublicKey;       // token program owner (Token2022 aware)
  transferHookAccountMetas: AccountMeta[];
}
```

### Strategy & Quote Types

- `StrategyParameters { minBinId, maxBinId, strategyType, singleSidedX? }`
- `SwapQuote { consumedInAmount, outAmount, fee, protocolFee, minOutAmount, priceImpact, binArraysPubkey, endPrice }`
- `SwapQuoteExactOut { inAmount, outAmount, fee, protocolFee, maxInAmount, binArraysPubkey }`
- `BinLiquidity`: per-bin view containing supply, token balances, prices, fee/reward per token stored.

### Static Utilities

- `DLMM.getLbPairs` – bulk fetch all program `lbPair` accounts.
- `DLMM.getPairPubkeyIfExists`/`getCustomizablePermissionlessLbPairIfExists` – check for existing pools.
- `DLMM.createMultiple` – instantiate many pools in a single RPC pass.
- `DLMM.getAllPresetParameters` – load preset fee/bin-step configurations.
- `DLMM.getAllLbPairPositionsByUser` – aggregate every position for a wallet across pools.
- `DLMM.getPricePerLamport`, `DLMM.getBinIdFromPrice` – convert between UI price and bin IDs.

---

## 3. Installation & Setup

```bash
pnpm add @meteora-ag/dlmm
# or
npm install @meteora-ag/dlmm
```

Example bootstrap:

```ts
import { Connection, PublicKey } from "@solana/web3.js";
import DLMM, { Network, StrategyType } from "@meteora-ag/dlmm";
import { BN } from "@coral-xyz/anchor";

const connection = new Connection("https://api.mainnet-beta.solana.com", "confirmed");

// 1. Known LB pair address
const pair = new PublicKey("ARwi1S4DaiTG5DX7S4M4ZsrXqpMD1MrTmbu9ue2tpmEq");
const dlmm = await DLMM.create(connection, pair, { cluster: Network.MAINNET });

// 2. Discovery via Meteora API
const response = await fetch("https://dlmm-api.meteora.ag/pair/all");
const pairs = await response.json();
const usdcUsdt = pairs.find((p: any) => p.tokenXMint === USDC && p.tokenYMint === USDT);
if (!usdcUsdt) throw new Error("Pair not found");
const dlmmDiscovered = await DLMM.create(connection, new PublicKey(usdcUsdt.lbPair));
```

Notes:

- Always validate user-supplied addresses before constructing `PublicKey`s.
- `DLMM.createMultiple(connection, [pubkeys], opt)` is strongly recommended for bots tracking many pools.
- When overriding programs (e.g. local validator), pass `{ programId: myProgramId }` in `Opt`.

---

## 4. Pool Creation & Management APIs

### Customizable Permissionless Pools

- `DLMM.createCustomizablePermissionlessLbPair2` (supports SPL & Token-2022)
- `DLMM.createCustomizablePermissionlessLbPair` (SPL-only)

Parameters:

| Name | Type | Description |
| --- | --- | --- |
| `binStep` | `BN` | Tick spacing (basis points). |
| `tokenX`, `tokenY` | `PublicKey` | Mints (order agnostic; PDAs sort internally). |
| `activeId` | `BN` | Initial bin ID `(1 + binStep/10000)^{activeId}` sets price. |
| `feeBps` | `BN` | Swap fee in basis points. Translated to on-chain base factor. |
| `activationType` | `ActivationType` | `Timestamp` or `Slot`. Determines interpretation of `activationPoint`. |
| `hasAlphaVault` | `boolean` | Enables Meteora vault hooking. |
| `creatorPoolOnOffControl?` | `boolean` | Allows creator to enable/disable pool pre-activation. |
| `activationPoint?` | `BN` | Optional start time/slot. |

Internals:

- PDAs derived via `deriveCustomizablePermissionlessLbPair`, `deriveReserve`, `deriveOracle` (`helpers/derive.ts`).
- Bitmap extension computed by `binIdToBinArrayIndex` + `isOverflowDefaultBinArrayBitmap`.
- Fee parameters: `computeBaseFactorFromFeeBps(binStep, feeBps)` -> `(baseFactor, baseFeePowerFactor)` – ensures fits `u16`, otherwise increments power of 10.
- For Token-2022, token badges may exist; the SDK checks `getMultipleAccountsInfo` and uses actual PDAs only if minted.

### Permissioned Pools

- `DLMM.createLbPair` – legacy, SPL-only, requires `presetParameter` PDA.
- `DLMM.createLbPair2` – Token-2022 aware, pulls `presetParameter2`. Uses `getPairPubkeyIfExists` to prevent duplicates.

### Administration

- `dlmm.setActivationPoint(activationPoint: BN)` – admin only (creator).
- `dlmm.setPairStatus(enabled: boolean)` – toggles permissioned pairs.
- `dlmm.setPairStatusPermissionless(enable: boolean, creator: PublicKey)` – for customizable pools with `creator_pool_on_off_control` set. Requires creator signature.

### Price/Bin Utilities

```ts
const lamportPrice = dlmm.toPricePerLamport(uiPrice);           // UI → lamport price
const backToUi = dlmm.fromPricePerLamport(Number(lamportPrice));
const binId = dlmm.getBinIdFromPrice(uiPrice, true /* floor */);
const { activeBin, bins } = await dlmm.getBinsBetweenLowerAndUpperBound(…);
```

---

## 5. Position Lifecycle

### Quoting & Costs

- `dlmm.quoteCreatePosition({ strategy })` – returns number of `PositionV2` accounts, SOL rent, bin array bitmap fee, and transaction count needed for the specified strategy range.
- `dlmm.quoteExtendPosition(currentMin, currentMax, binCountToExpand)` – rent estimate for extending an existing position range.

### Creation & Liquidity Addition

```ts
const strategy = { minBinId, maxBinId, strategyType: StrategyType.Spot };

const position = Keypair.generate();
const initTx = await dlmm.initializePositionAndAddLiquidityByStrategy({
  positionPubKey: position.publicKey,
  user: wallet.publicKey,
  totalXAmount: new BN(1_000_000),
  totalYAmount: new BN(500_000),
  strategy,
  slippage: 50,   // 0.5%
});
```

`initializePositionAndAddLiquidityByStrategy` handles:

1. `initializePosition(minBinId, width)`.
2. Bin array creation via `createBinArraysIfNeeded` (derives coverage with `getBinArrayIndexesCoverage`).
3. ATA setup (including Token-2022 transfer hook accounts) via `getOrCreateATAInstruction`.
4. Optional WSOL wrap/unwrap.
5. Strategy parameter translation: `toStrategyParameters(strategy)` to `ProgramStrategyParameter`.
6. Build `addLiquidityByStrategy2` instruction with `LiquidityParameterByStrategy`.
7. Appends compute budget instruction from `getEstimatedComputeUnitIxWithBuffer`.

### Adding to Existing Positions

- `addLiquidityByStrategy({ positionPubKey, totalXAmount, totalYAmount, strategy, user, slippage? })`
- `addLiquidityByStrategyChunkable` – splits into multiple transactions for large ranges (70+ bins).
- Deprecated weight-based variants: `addLiquidityByWeight`, `initializePositionAndAddLiquidityByWeight` (accept `xYAmountDistribution: BinAndAmount[]`).

### Removal & Closure

```ts
const removeTxs = await dlmm.removeLiquidity({
  user: wallet.publicKey,
  position: positionPublicKey,
  fromBinId: lower,
  toBinId: upper,
  bps: new BN(10_000),           // remove 100%
  shouldClaimAndClose: true,
});
```

`removeLiquidity` pipeline:

- Loads `PositionV2` via `wrapPosition`, filters bins with non-zero liquidity.
- Normalizes requested range to actual `[lower, upper]` with liquidity.
- Prepares ATA instructions for owner, feeOwner, reward accounts.
- Optional claim reward/fee instructions (`claimReward2`, `claimFee2`) if `shouldClaimAndClose`.
- For each chunk, builds `removeLiquidityByRange2` instruction and wraps with compute budget.
- Returns array of transactions to send sequentially.

Cleanup helpers:

- `closePositionIfEmpty({ owner, position })` – only closes if no liquidity (safe idempotent).
- `closePosition({ owner, position })` – uses `closePosition2`, requires owner signature.

### Position Inspection

- `dlmm.getPosition(positionPubKey)` – decodes `PositionV2`, fetches covering bin arrays, produces `LbPosition` with `PositionData` (per-bin amounts, fees, rewards, timestamps).
- `DLMM.getAllLbPairPositionsByUser(connection, owner, opt?)` – returns `Map<string, PositionInfo>` grouping positions by pair, complete with token metadata.
- `dlmm.getPositionsByUserAndLbPair(owner?)` – convenience when you already hold the `DLMM` instance.

### Locks & Operators

- `dlmm.getLbPairLockInfo(lockDurationOpt?)` – enumerates positions with `lock_release_point` beyond current point + offset.
- `initializePositionByOperator` (internal) + `seedLiquidity` allow operators to create positions for other owners with optional fee owner and timelock.

---

## 6. Liquidity Operations & Seeding

### Seeding Multiple Positions

```ts
const resp = await dlmm.seedLiquidity(
  ownerPubkey,
  new BN(10_000_000_000),  // lamports of token X supplied by operator
  2.0,                     // curvature (k = 1/curvature)
  1.01,                    // min UI price
  1.05,                    // max UI price
  basePda,
  payer.publicKey,
  feeOwnerPubkey,
  operatorPubkey,
  new BN(currentSlot + 20_000),
  true                     // send 1 lamport to owner as proof
);
```

`seedLiquidity` steps:

1. Convert UI price range to bin IDs using `DLMM.getBinIdFromPrice` (ensures `minBinId ≥ activeId`).
2. Compute per-bin amounts with `generateAmountForBinRange` (gaussian-like distribution parameterized by curvature `k = 1 / curvature`).
3. Determine compression multiplier: `findOptimumDecompressMultiplier` ensures u32 compressed amounts are non-zero.
4. Compress amounts, redistribute compression loss via `distributeAmountToCompressedBinsByRatio`.
5. For each block of bins (`DEFAULT_BIN_PER_POSITION` width):
   - Create bin arrays as needed.
   - Initialize position via `initializePositionByOperator` if absent.
   - Optionally initialize bitmap extension if overflow occurs.
   - Deposit with `addLiquidityOneSidePrecise2` (compressed) and a trailing `addLiquidity2` to handle compression loss.
6. Optionally send 1 lamport of token X to owner as proof (initializing ATA if empty).
7. Returns `SeedLiquidityResponse` summarizing lamport fees (token prove ATA, bin arrays, positions) and instruction groups to submit.

### Single-Bin Seeding

`dlmm.seedLiquiditySingleBin(...)` – simplified deposit into one bin using `addLiquidity2`.

### Rebalancing

Advanced flows live in `helpers/rebalance/` and `RebalanceStrategyBuilder`:

- Evaluate current position bin data, compute add/remove instructions with `RebalancePosition`.
- Utilities like `getRebalanceBinArrayIndexesAndBitmapCoverage`, `getPositionExpandRentExemption`, and `buildLiquidityStrategyParameters` support complex strategies (e.g., migrating liquidity around active bin, equalizing bin supply).

---

## 7. Swap & Quote Flow

### Quoting (off-chain)

```ts
const binArrays = await dlmm.getBinArrayForSwap(true);           // swap Y -> X
const quote = dlmm.swapQuote(new BN(100_000), true, new BN(20), binArrays);
console.log(`Min out: ${quote.minOutAmount.toString()}`);
```

- `swapQuote(inAmount, swapForY, allowedSlippage, binArrays, isPartialFill?, maxExtraBinArrays=0)`
- `swapQuoteExactOut(outAmount, swapForY, allowedSlippage, binArrays, maxExtraBinArrays=0)`

Internal mechanics:

1. Clone `lbPair.vParameters` & `sParameters`. Update reference using static methods `DLMM.updateReference` and `DLMM.updateVolatilityAccumulator` with current timestamp.
2. Iterate bins via `findNextBinArrayWithLiquidity`, stepping `activeId` until desired amount satisfied.
3. Per bin, call `swapExactInQuoteAtBin` / `swapExactOutQuoteAtBin` (see §10) to determine consumed/given amounts, including fees and protocol share.
4. Track bins traversed; optionally discover `maxExtraBinArrays` more to include in transaction.
5. Adjust for Token-2022 transfer fees using `calculateTransferFeeIncludedAmount` or `calculateTransferFeeExcludedAmount` (depending on direction).
6. Output includes price impact (`Decimal`), `minOutAmount`/`maxInAmount`, and `binArraysPubkey` set.

### Execution (on-chain)

```ts
const swapTx = await dlmm.swap({
  inToken: dlmm.tokenY.publicKey,
  outToken: dlmm.tokenX.publicKey,
  inAmount: new BN(100_000),
  minOutAmount: quote.minOutAmount,
  lbPair: dlmm.pubkey,
  user: wallet.publicKey,
  binArraysPubkey: quote.binArraysPubkey,
});
await sendAndConfirmTransaction(connection, swapTx, [wallet]);
```

Available methods:

| Method | Description |
| --- | --- |
| `swap` | Exact-in with slippage bound (`minOutAmount`). |
| `swapExactOut` | Exact-out with `maxInAmount` cap. Wraps SOL for entire max amount then unwraps leftovers. |
| `swapWithPriceImpact` | Similar to exact-in but user specifies maximum price impact in BPS. |

Shared workflow:

1. Create ATAs for in/out tokens (`getOrCreateATAInstruction`).
2. Handle WSOL: wrap before call, unwrap after (only if tokens involve native mint).
3. Collect Token-2022 transfer-hook metas via `getPotentialToken2022IxDataAndAccounts(ActionType.Liquidity)`.
4. Build `binArrays` metas array.
5. Invoke Anchor method: `.swap2`, `.swapExactOut2`, `.swapWithPriceImpact2`.
6. Append compute budget instruction:
   - `swap` & `swapWithPriceImpact` use dynamic estimate (`getEstimatedComputeUnitIxWithBuffer`).
   - `swapExactOut` currently sets fixed limit of `1_400_000` units (see TODO in code).

### Helpers

- `dlmm.getBinArrayForSwap(swapForY, count=4)` – collects PDAs around active bin, stepping in swap direction until `count` arrays are found or liquidity exhausted.
- `DLMM.capSlippagePercentage`, `getAndCapMaxActiveBinSlippage` – convert user slippage percentage to bin offset.

---

## 8. Reward & Fee Claiming

### Liquidity Mining

- `dlmm.claimLMReward({ owner, position })`: returns `Transaction[]`. Throws if `isPositionNoReward`.
- `dlmm.claimAllLMRewards({ owner, positions })`: filters positions with outstanding rewards, batches into groups of `MAX_CLAIM_ALL_ALLOWED` (2) for compute safety.

### Swap Fees

- `dlmm.claimSwapFee({ owner, position })`: optionally bounded to bin range (default full range). Throws if `isPositionNoFee`.
- `dlmm.claimAllSwapFee({ owner, positions })`: aggregated variant.

Internals:

- `createClaimBuildMethod` & `createClaimSwapFeeMethod` orchestrate per-position instructions, attach token-2022 metas as necessary.
- Each returned transaction is prefixed by `ComputeBudgetProgram.setComputeUnitLimit` with dynamic units.

### Emission & Fee Information

- `dlmm.getEmissionRate()` – returns human-readable `Decimal` rates for reward tokens (0 if reward schedule ended).
- `dlmm.getFeeInfo()` – computes base fee %, max fee %, and protocol share (%) from on-chain parameters.
- `dlmm.getDynamicFee()` – calculates current total fee (base + variable) in percent using volatility accumulator.

---

## 9. Helper & Utility Catalog

| Helper | Description |
| --- | --- |
| `helpers/derive.ts` | PDA derivations for lbPair, bin arrays, positions, reserves, customizable pools, token badges. |
| `helpers/binArray.ts` | Bin ID ⇄ array index conversions, bitmap extension detection, coverage helpers. |
| `helpers/math.ts` | Fixed-point arithmetic, gaussian distributions, bin deposit compression, base factor computation. |
| `helpers/fee.ts` | Fee calculations, swap quote primitives per bin. |
| `helpers/weight.ts` | Price computation per bin, gaussian weight generation for strategies. |
| `helpers/strategy.ts` | High-level conversion from strategy type to bin allocations (spot-balanced, curve, bid-ask, imbalanced). |
| `helpers/token_2022.ts` | Token-2022 transfer fee inclusion/exclusion, transfer-hook meta resolution. |
| `helpers/computeUnit.ts` | Transaction simulation to derive compute unit usage plus buffer heuristics (min 50k, max 200k). |
| `helpers/positions/` | Wrappers for `PositionV2` data, bin coverage, rent estimation for expansion. |
| `helpers/rebalance/` | Rebalance strategy builders, deposit/withdraw simulation, bin targeting. |
| `helpers/index.ts` | Re-exports, plus utilities like `chunks`, `chunkedGetMultipleAccountInfos`, `createProgram`, `wrapSOLInstruction`. |

Remember: Every helper ensures Token-2022 compatibility by adding transfer-hook accounts when mint owner equals `TOKEN_2022_PROGRAM_ID`.

---

## 10. Math & Formula Reference

- **Bin price**: `price = (1 + binStep / 10_000)^{binId}`.
- **Bin ID from price**: `binId = log(price) / log(1 + binStep/10_000)` (rounded floor/ceil depending on min/max flag).
- **Fixed-point conversions**: `SCALE_OFFSET = 64`. Use `mulShr`, `shlDiv` for Q64.64 operations.
- **Fees**:
  - `baseFee = baseFactor * binStep * 10 * 10^{baseFeePowerFactor}`.
  - `variableFee = variableFeeControl > 0 ? (volatilityAccumulator^2 * binStep^2 * variableFeeControl) / 100_000_000_000 : 0`.
  - `totalFee = min(baseFee + variableFee, MAX_FEE_RATE)`.
  - `computeFee(inAmount) = inAmount * totalFee / (FEE_PRECISION - totalFee)` (ceiled).
  - `computeProtocolFee(fee) = fee * protocolShare / BASIS_POINT_MAX`.
- **Liquidity deposit distribution**:
  - Gaussian-based (curved) strategies use `gaussian(mean, variance)` from the `gaussian` package, normalized to 10,000 bps per side.
  - Spot balanced strategies allocate 50% around active bin (with half in the active bin if both tokens supplied).
- **Compression**:
  - Deposits for seeding leverage `findOptimumDecompressMultiplier` to ensure compressed amounts (u32) remain non-zero and sum to original amount ± rounding loss.
  - `distributeAmountToCompressedBinsByRatio` redistributes compression loss proportionally across bins.

---

## 11. Smart Contract Interaction Model

- **Program ID**: `LBCLMM_PROGRAM_IDS` defaults to `LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo` on mainnet/devnet. Can override via `Opt.programId`.
- **PDAs**:
  - `lbPair` – `[minMint, maxMint, binStep, baseFactor?]` (customizable uses ILM base key).
  - `reserve` – `[lbPair, mint]`.
  - `binArray` – `["bin_array", lbPair, index]` (signed index stored as little-endian bytes, two’s complement for negatives).
  - `position` – `["position", lbPair, base, lowerBinId, width]`.
  - `oracle` – `["oracle", lbPair]`.
  - `binArrayBitmapExtension` – optional overlay when bin arrays exceed default bitmap range.
- **Accounts & Layouts**:
  - `LbPair` struct holds `parameters` (`sParameters`) and `vParameters` (volatility), `rewardInfos`, `reserveX/Y`, `tokenX/YMint`, `creator`, `activationType`, etc.
  - `BinArray` stores `index` and 64 `bins` (`amountX`, `amountY`, `liquiditySupply`, fee/reward per token stored, `price` stored as Q64.64 for deterministic conversions).
  - `PositionV2` includes `lowerBinId`, `upperBinId`, `owner`, `feeOwner`, `operator`, `lockReleasePoint`, `liquidityShares[1400]`, accrued rewards/fees.
- **Token programs**:
  - Each `TokenReserve.owner` indicates whether the reserve uses SPL Token (`TOKEN_PROGRAM_ID`) or Token-2022 (`TOKEN_2022_PROGRAM_ID`). The SDK fetches transfer-hook metas accordingly.
- **Errors**:
  - Use `new DLMMError(error)` (from `src/dlmm/error.ts`) to parse Anchor logs or IDL error codes into `errorCode`, `errorName`, `errorMessage`.
  - SDK-specific validation uses `DlmmSdkError` (`name`: `"SWAP_QUOTE_INSUFFICIENT_LIQUIDITY"`, `"INVALID_MAX_EXTRA_BIN_ARRAYS"`).

---

## 12. Integration Best Practices (Telegram Bot)

1. **Connection strategy**: Maintain a single `Connection` instance per RPC endpoint. Consider fallback RPCs and rate limiting. Use WebSocket subscriptions for `LbPair` account updates.
2. **State caching**: Use `DLMM.createMultiple` at startup to load all target pools. Call `dlmm.refetchStates()` before performing swaps/liquidity ops to refresh `activeId`, reserves, and transfer-hook metas.
3. **Pool discovery**: Poll `https://dlmm-api.meteora.ag/pair/all` periodically (e.g. every 5 minutes) or on-demand to surface new pools.
4. **User input validation**: Validate addresses, bin ranges, and amounts before invoking SDK methods. Present slippage and price-impact controls in basis points.
5. **Transaction handling**:
   - All SDK methods return unsigned `Transaction` objects—your bot must gather signatures (via wallet adapters, custodial signers, or user-supplied private keys).
   - Always simulate with `connection.simulateTransaction` before send to catch compute or account missing errors.
   - Submit transactions sequentially when returned as arrays (order matters for seeded deposit groups, chunked liquidity operations, etc.).
6. **Rate limiting & caching**: Cache swap quotes or active bin data for short intervals (e.g. 5 seconds) to avoid excess RPC calls under load.
7. **Compute budgets**: Do not strip the compute-limit instructions inserted by the SDK. If you append additional instructions, keep compute-limit at the beginning.
8. **Monitoring**: Subscribe to `lbPair` accounts and `position` PDAs to trigger alerts (price cross, liquidity removal, lock release). Use `getBinsBetweenMinAndMaxPrice` for UI insights.
9. **Error surfacing**: Wrap send/confirm calls in `try/catch` and present decoded `DLMMError` info to chat users for actionable feedback.
10. **Automation**: For automated rebalances or DCA strategies, rely on `RebalanceStrategyBuilder` to compute the necessary instructions while respecting bin-array constraints and rent costs.

---

## 13. Sample Workflows

### A. Balanced Position Lifecycle (Mainnet USDC–USDT)

```ts
const pair = new PublicKey("ARwi1S4DaiTG5DX7S4M4ZsrXqpMD1MrTmbu9ue2tpmEq");
const dlmm = await DLMM.create(connection, pair, { cluster: Network.MAINNET });

const activeBin = await dlmm.getActiveBin();
const strategy = {
  minBinId: activeBin.binId - 10,
  maxBinId: activeBin.binId + 10,
  strategyType: StrategyType.Spot,
};

const position = Keypair.generate();
const initTx = await dlmm.initializePositionAndAddLiquidityByStrategy({
  positionPubKey: position.publicKey,
  user: wallet.publicKey,
  totalXAmount: new BN(1_000_000),
  totalYAmount: new BN(1_000_000),
  strategy,
});
await sendAndConfirmTransaction(connection, initTx, [wallet, position]);

const addTx = await dlmm.addLiquidityByStrategy({
  positionPubKey: position.publicKey,
  user: wallet.publicKey,
  totalXAmount: new BN(500_000),
  totalYAmount: new BN(500_000),
  strategy,
});
await sendAndConfirmTransaction(connection, addTx, [wallet]);

const removeTxs = await dlmm.removeLiquidity({
  user: wallet.publicKey,
  position: position.publicKey,
  fromBinId: strategy.minBinId,
  toBinId: strategy.maxBinId,
  bps: new BN(10_000),         // remove 100%
  shouldClaimAndClose: true,
});
for (const tx of removeTxs) {
  await sendAndConfirmTransaction(connection, tx, [wallet]);
}
```

### B. Swap with 0.2% Slippage (Y → X)

```ts
const binArrays = await dlmm.getBinArrayForSwap(true);
const quote = dlmm.swapQuote(new BN(100_000), true, new BN(20), binArrays);

const swapTx = await dlmm.swap({
  inToken: dlmm.tokenY.publicKey,
  outToken: dlmm.tokenX.publicKey,
  inAmount: new BN(100_000),
  minOutAmount: quote.minOutAmount,
  lbPair: dlmm.pubkey,
  user: wallet.publicKey,
  binArraysPubkey: quote.binArraysPubkey,
});
await sendAndConfirmTransaction(connection, swapTx, [wallet]);
```

### C. Claim Rewards & Fees

```ts
const position = await dlmm.getPosition(positionPubkey);
const claimRewardTxs = await dlmm.claimLMReward({ owner: wallet.publicKey, position });
for (const tx of claimRewardTxs) {
  await sendAndConfirmTransaction(connection, tx, [wallet]);
}

const claimFeeTxs = await dlmm.claimSwapFee({ owner: wallet.publicKey, position });
for (const tx of claimFeeTxs) {
  await sendAndConfirmTransaction(connection, tx, [wallet]);
}
```

### D. Seed Liquidity for Launch

```ts
const seedResp = await dlmm.seedLiquidity(
  ownerPubkey,
  new BN(100_000_000_000),   // allocate token X across bins
  1.5,                        // curvature (k ≈ 0.666)
  0.9,
  1.1,
  basePda,
  payer.publicKey,
  feeOwnerPubkey,
  operatorPubkey,
  new BN(currentSlot + 5_000),
  true
);

for (const group of seedResp.groupedInstructions) {
  const tx = new Transaction({ feePayer: payer.publicKey, ...(await connection.getLatestBlockhash()) });
  tx.add(...group);
  await sendAndConfirmTransaction(connection, tx, [payer, operator]);
}
```

---

## 14. Additional Resources

- **Docs**
  - [Meteora DLMM Overview](https://docs.meteora.ag/overview/products/dlmm/what-is-dlmm)
  - [DLMM Concepts](https://docs.meteora.ag/overview/products/dlmm/dlmm-concepts)
  - [DLMM Formulas](https://docs.meteora.ag/overview/products/dlmm/dlmm-formulas)
  - [Strategies & Use Cases](https://docs.meteora.ag/overview/products/dlmm/strategies-and-use-cases)
  - [Fee Calculation](https://docs.meteora.ag/overview/products/dlmm/dlmm-fee-calculation)
- **Repo Cross-References**
  - Rust program & CLI: see `/commons` & `/cli` directories (same workspace).
  - Market-making service using this SDK: `/market_making`.
- **Support**
  - Meteora Discord (for integration questions)
  - Telegram dev channels (for bot-specific support)

---

Use this document as a living reference when building automation on top of Meteora DLMM. Always validate against the latest on-chain program/IDL when upgrading the SDK, and watch the repository changelog for modifications to instruction signatures or helper behavior.
