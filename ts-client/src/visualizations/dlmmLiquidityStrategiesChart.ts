export type DlmmStrategyName = "Spot" | "Curve" | "Bid-Ask";

interface StrategyColours {
  background: string;
  border: string;
}

interface StrategyDefinition {
  name: DlmmStrategyName;
  chartTitle: string;
  colour: StrategyColours;
  depositShares: number[];
}

type TooltipContext = {
  dataset?: { label?: string };
  parsed?: { y?: number };
};

export interface DlmmStrategyChartOptions {
  /**
   * Total notional amount of the new liquidity deposit (e.g. $10,000).
   */
  totalDeposit?: number;
  /**
   * Reference price for the active bin (e.g. 1.00 for USDC-USDT).
   */
  basePrice?: number;
  /**
   * Bin step expressed as a decimal (e.g. 0.001 = 10 bps).
   */
  binStep?: number;
  /**
   * Number of bins on each side of the active bin to visualise (default 10 -> 21 bins total).
   */
  binRange?: number;
  /**
   * Aggregate liquidity that already exists in the pool, used to illustrate stacking.
   */
  existingPoolLiquidity?: number;
}

export interface DlmmStrategyChartDataset {
  strategy: DlmmStrategyName;
  chart: ChartConfiguration;
  labels: string[];
  prices: number[];
  depositByBin: number[];
  existingLiquidityByBin: number[];
  totalLiquidityByBin: number[];
}

export interface ChartConfiguration {
  type: "bar";
  data: {
    labels: string[];
    datasets: Array<{
      label: string;
      data: number[];
      backgroundColor: string;
      borderColor: string;
      borderWidth: number;
      borderRadius?: number;
      stack: string;
      order?: number;
    }>;
  };
  options: Record<string, unknown>;
  plugins?: Array<Record<string, unknown>>;
}

const DEFAULTS: Required<DlmmStrategyChartOptions> = {
  totalDeposit: 10_000,
  basePrice: 1,
  binStep: 0.001,
  binRange: 10,
  existingPoolLiquidity: 15_000,
};

const COLOURS: Record<DlmmStrategyName, StrategyColours> = {
  Spot: {
    background: "rgba(37, 99, 235, 0.75)",
    border: "rgba(37, 99, 235, 1)",
  },
  Curve: {
    background: "rgba(34, 197, 94, 0.75)",
    border: "rgba(34, 197, 94, 1)",
  },
  "Bid-Ask": {
    background: "rgba(236, 72, 153, 0.75)",
    border: "rgba(236, 72, 153, 1)",
  },
};

const EXISTING_POOL_COLOUR: StrategyColours = {
  background: "rgba(148, 163, 184, 0.55)",
  border: "rgba(148, 163, 184, 1)",
};

export function buildDlmmLiquidityStrategyCharts(
  options: DlmmStrategyChartOptions = {}
): DlmmStrategyChartDataset[] {
  const {
    totalDeposit,
    basePrice,
    binStep,
    binRange,
    existingPoolLiquidity,
  } = { ...DEFAULTS, ...options };

  const bins = Array.from({ length: binRange * 2 + 1 }, (_, idx) => idx - binRange);
  const prices = bins.map((bin) =>
    Number((basePrice * Math.pow(1 + binStep, bin)).toFixed(4))
  );
  const labels = bins.map(
    (bin, idx) => `Bin ${bin} ($${prices[idx].toFixed(4)})`
  );
  const activeLabel = labels[bins.indexOf(0)];

  const existingPoolWeights = bins.map((bin) =>
    Math.exp(-0.5 * Math.pow(bin / Math.max(3, binRange / 3), 2))
  );
  const existingLiquidityByBin = allocateLiquidity(
    existingPoolLiquidity,
    normalizeWeights(existingPoolWeights)
  );

  const strategyDefinitions: StrategyDefinition[] = [
    {
      name: "Spot",
      chartTitle: "Spot Strategy: Even Depth",
      colour: COLOURS.Spot,
      depositShares: bins.map(() => 1 / bins.length),
    },
    {
      name: "Curve",
      chartTitle: "Curve Strategy: Concentrated Around Price",
      colour: COLOURS.Curve,
      depositShares: bins.map((bin) => {
        if (Math.abs(bin) <= 2) {
          return 0.7 / 5; // 70% across central five bins
        }
        if (Math.abs(bin) <= 4) {
          return 0.2 / 4; // 20% across bins immediately outside the core
        }
        return 0.1 / (bins.length - 9); // Remaining 10% across the outer bins
      }),
    },
    {
      name: "Bid-Ask",
      chartTitle: "Bid-Ask Strategy: Liquidity on Range Edges",
      colour: COLOURS["Bid-Ask"],
      depositShares: bins.map((bin) => {
        if (bin <= -6) {
          return 0.4 / 5; // 40% across the lower range edge
        }
        if (bin >= 6) {
          return 0.4 / 5; // 40% across the upper range edge
        }
        return 0.2 / (bins.length - 10); // Middle receives the remaining 20%
      }),
    },
  ];

  return strategyDefinitions.map((strategy) => {
    const depositByBin = allocateLiquidity(
      totalDeposit,
      strategy.depositShares
    );

    const totalLiquidityByBin = bins.map(
      (_, idx) => existingLiquidityByBin[idx] + depositByBin[idx]
    );

    return {
      strategy: strategy.name,
      chart: createChartConfiguration({
        labels,
        activeLabel,
        existingLiquidity: existingLiquidityByBin,
        depositLiquidity: depositByBin,
        strategy,
      }),
      labels,
      prices,
      depositByBin,
      existingLiquidityByBin,
      totalLiquidityByBin,
    };
  });
}

function createChartConfiguration(params: {
  labels: string[];
  activeLabel: string;
  existingLiquidity: number[];
  depositLiquidity: number[];
  strategy: StrategyDefinition;
}): ChartConfiguration {
  const { labels, activeLabel, existingLiquidity, depositLiquidity, strategy } =
    params;

  return {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Existing Pool Liquidity",
          data: existingLiquidity,
          backgroundColor: EXISTING_POOL_COLOUR.background,
          borderColor: EXISTING_POOL_COLOUR.border,
          borderWidth: 1,
          borderRadius: 2,
          stack: "liquidity",
          order: 1,
        },
        {
          label: `${strategy.name} Deposit`,
          data: depositLiquidity,
          backgroundColor: strategy.colour.background,
          borderColor: strategy.colour.border,
          borderWidth: 1,
          borderRadius: 2,
          stack: "liquidity",
          order: 2,
        },
      ],
    },
    options: {
      responsive: true,
      interaction: { mode: "index", intersect: false },
      maintainAspectRatio: false,
      layout: {
        padding: {
          left: 16,
          right: 24,
          top: 24,
          bottom: 16,
        },
      },
      scales: {
        x: {
          stacked: true,
          title: {
            display: true,
            text: "Bin Index (Price Level)",
          },
          ticks: {
            maxRotation: 0,
            minRotation: 0,
          },
        },
        y: {
          stacked: true,
          title: {
            display: true,
            text: "Liquidity Depth (Token Units)",
          },
          ticks: {
            callback: (value: number | string) =>
              typeof value === "number"
                ? formatNumber(value)
                : formatNumber(Number(value)),
          },
        },
      },
      plugins: {
        legend: {
          position: "top",
        },
        title: {
          display: true,
          text: strategy.chartTitle,
        },
        tooltip: {
          callbacks: {
            label(context: TooltipContext) {
              const label = context.dataset?.label ?? "";
              const value = context.parsed?.y ?? 0;
              return `${label}: ${formatNumber(value)}`;
            },
          },
        },
        annotation: {
          annotations: {
            activeBin: {
              type: "line",
              scaleID: "x",
              value: activeLabel,
              borderColor: "rgba(239, 68, 68, 0.9)",
              borderWidth: 2,
              borderDash: [4, 4],
              label: {
                display: true,
                content: "Active Bin",
                position: "end",
                backgroundColor: "rgba(239, 68, 68, 0.9)",
                color: "#ffffff",
                padding: 4,
              },
            },
          },
        },
      },
    },
    plugins: [],
  };
}

function normalizeWeights(weights: number[]): number[] {
  const sum = weights.reduce((acc, weight) => acc + weight, 0);
  return weights.map((weight) => weight / sum);
}

function allocateLiquidity(total: number, shares: number[]): number[] {
  const allocations = shares.map((share) => roundToTwo(total * share));
  const difference = roundToTwo(
    total - allocations.reduce((acc, amount) => acc + amount, 0)
  );

  if (difference !== 0) {
    const adjustmentIndex = findAdjustmentIndex(allocations);
    allocations[adjustmentIndex] = roundToTwo(
      allocations[adjustmentIndex] + difference
    );
  }

  return allocations;
}

function findAdjustmentIndex(values: number[]): number {
  const nonZeroIndex = values.findIndex((value) => value > 0);
  return nonZeroIndex === -1 ? values.length - 1 : nonZeroIndex;
}

function roundToTwo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatNumber(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1)}K`;
  }
  return value.toFixed(2);
}
