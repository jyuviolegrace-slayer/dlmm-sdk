# DLMM Liquidity Strategy Visualizations

This guide turns the discrete mechanics of a Meteora DLMM pool into an intuitive visual story. Every bar represents a bin, the dashed red marker highlights the active bin, and stacked colours distinguish existing pool depth from a new $10,000 deposit. The examples assume a USDC-USDT pool priced at $1.00 with a 10 bp bin step (0.1%), covering bins -10 through +10 ($0.9901 to $1.0100).

## Shared assumptions

- Active bin: 0 (price $1.00).
- Bin step: 10 bp → each neighbouring bin is ~0.1% away.
- Range: 21 bins (from -10 to +10) to mirror the SDK strategy helpers.
- Existing pool liquidity: $15,000 distributed in a soft bell curve to mimic typical organic depth.
- New deposit: $10,000 split per strategy.
- Colours: grey for existing pool depth, blue/green/pink for the deposit strategies.

## Spot strategy – balanced depth

Uniform allocation spreads liquidity evenly, supporting symmetric flow around the active price. Fees accrue steadily but capital is less concentrated near the market, so the position captures a broader (yet shallower) range of flow and is less exposed to price migration risk.

```chart
const spotStrategyChart = {
  type: 'bar',
  data: {
    labels: [
      'Bin -10 ($0.9901)',
      'Bin -9 ($0.9910)',
      'Bin -8 ($0.9920)',
      'Bin -7 ($0.9930)',
      'Bin -6 ($0.9940)',
      'Bin -5 ($0.9950)',
      'Bin -4 ($0.9960)',
      'Bin -3 ($0.9970)',
      'Bin -2 ($0.9980)',
      'Bin -1 ($0.9990)',
      'Bin 0 ($1.0000)',
      'Bin 1 ($1.0010)',
      'Bin 2 ($1.0020)',
      'Bin 3 ($1.0030)',
      'Bin 4 ($1.0040)',
      'Bin 5 ($1.0050)',
      'Bin 6 ($1.0060)',
      'Bin 7 ($1.0070)',
      'Bin 8 ($1.0080)',
      'Bin 9 ($1.0090)',
      'Bin 10 ($1.0100)'
    ],
    datasets: [
      {
        label: 'Existing Pool Liquidity',
        data: [
          19.99, 46.97, 100.93, 198.24, 355.83, 583.74, 875.21,
          1199.26, 1501.87, 1718.94, 1798.06, 1718.94, 1501.87,
          1199.26, 875.21, 583.74, 355.83, 198.24, 100.93, 46.97,
          19.97
        ],
        backgroundColor: 'rgba(148, 163, 184, 0.55)',
        borderColor: 'rgba(148, 163, 184, 1)',
        borderWidth: 1,
        borderRadius: 2,
        stack: 'liquidity',
        order: 1
      },
      {
        label: 'Spot Deposit',
        data: [
          476.2, 476.19, 476.19, 476.19, 476.19, 476.19, 476.19,
          476.19, 476.19, 476.19, 476.19, 476.19, 476.19, 476.19,
          476.19, 476.19, 476.19, 476.19, 476.19, 476.19, 476.19
        ],
        backgroundColor: 'rgba(37, 99, 235, 0.75)',
        borderColor: 'rgba(37, 99, 235, 1)',
        borderWidth: 1,
        borderRadius: 2,
        stack: 'liquidity',
        order: 2
      }
    ]
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    layout: {
      padding: { left: 16, right: 24, top: 24, bottom: 16 }
    },
    scales: {
      x: {
        stacked: true,
        title: { display: true, text: 'Bin Index (Price Level)' },
        ticks: { maxRotation: 0, minRotation: 0 }
      },
      y: {
        stacked: true,
        title: { display: true, text: 'Liquidity Depth (Token Units)' },
        ticks: {
          callback: (value) => {
            if (typeof value !== 'number') return value;
            if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
            if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
            return value.toFixed(2);
          }
        }
      }
    },
    plugins: {
      legend: { position: 'top' },
      title: { display: true, text: 'Spot Strategy: Even Depth' },
      tooltip: {
        callbacks: {
          label(context) {
            const label = context.dataset?.label ?? '';
            const value = context.parsed?.y ?? 0;
            if (typeof value !== 'number') return label;
            if (value >= 1_000_000) return `${label}: ${(value / 1_000_000).toFixed(1)}M`;
            if (value >= 1_000) return `${label}: ${(value / 1_000).toFixed(1)}K`;
            return `${label}: ${value.toFixed(2)}`;
          }
        }
      },
      annotation: {
        annotations: {
          activeBin: {
            type: 'line',
            scaleID: 'x',
            value: 'Bin 0 ($1.0000)',
            borderColor: 'rgba(239, 68, 68, 0.9)',
            borderWidth: 2,
            borderDash: [4, 4],
            label: {
              display: true,
              content: 'Active Bin',
              position: 'end',
              backgroundColor: 'rgba(239, 68, 68, 0.9)',
              color: '#ffffff',
              padding: 4
            }
          }
        }
      }
    }
  }
};
```

## Curve strategy – concentrated core

A bell-shaped deposit focuses 70% of capital into the five central bins, tailing off towards the edges. Concentrating liquidity near the active price boosts fee capture while raising the risk that the position migrates out of range more quickly if the market trends.

```chart
const curveStrategyChart = {
  type: 'bar',
  data: {
    labels: [
      'Bin -10 ($0.9901)',
      'Bin -9 ($0.9910)',
      'Bin -8 ($0.9920)',
      'Bin -7 ($0.9930)',
      'Bin -6 ($0.9940)',
      'Bin -5 ($0.9950)',
      'Bin -4 ($0.9960)',
      'Bin -3 ($0.9970)',
      'Bin -2 ($0.9980)',
      'Bin -1 ($0.9990)',
      'Bin 0 ($1.0000)',
      'Bin 1 ($1.0010)',
      'Bin 2 ($1.0020)',
      'Bin 3 ($1.0030)',
      'Bin 4 ($1.0040)',
      'Bin 5 ($1.0050)',
      'Bin 6 ($1.0060)',
      'Bin 7 ($1.0070)',
      'Bin 8 ($1.0080)',
      'Bin 9 ($1.0090)',
      'Bin 10 ($1.0100)'
    ],
    datasets: [
      {
        label: 'Existing Pool Liquidity',
        data: [
          19.99, 46.97, 100.93, 198.24, 355.83, 583.74, 875.21,
          1199.26, 1501.87, 1718.94, 1798.06, 1718.94, 1501.87,
          1199.26, 875.21, 583.74, 355.83, 198.24, 100.93, 46.97,
          19.97
        ],
        backgroundColor: 'rgba(148, 163, 184, 0.55)',
        borderColor: 'rgba(148, 163, 184, 1)',
        borderWidth: 1,
        borderRadius: 2,
        stack: 'liquidity',
        order: 1
      },
      {
        label: 'Curve Deposit',
        data: [
          83.37, 83.33, 83.33, 83.33, 83.33, 83.33, 500,
          500, 1400, 1400, 1400, 1400, 1400, 500, 500,
          83.33, 83.33, 83.33, 83.33, 83.33, 83.33
        ],
        backgroundColor: 'rgba(34, 197, 94, 0.75)',
        borderColor: 'rgba(34, 197, 94, 1)',
        borderWidth: 1,
        borderRadius: 2,
        stack: 'liquidity',
        order: 2
      }
    ]
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    layout: {
      padding: { left: 16, right: 24, top: 24, bottom: 16 }
    },
    scales: {
      x: {
        stacked: true,
        title: { display: true, text: 'Bin Index (Price Level)' },
        ticks: { maxRotation: 0, minRotation: 0 }
      },
      y: {
        stacked: true,
        title: { display: true, text: 'Liquidity Depth (Token Units)' },
        ticks: {
          callback: (value) => {
            if (typeof value !== 'number') return value;
            if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
            if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
            return value.toFixed(2);
          }
        }
      }
    },
    plugins: {
      legend: { position: 'top' },
      title: { display: true, text: 'Curve Strategy: Concentrated Around Price' },
      tooltip: {
        callbacks: {
          label(context) {
            const label = context.dataset?.label ?? '';
            const value = context.parsed?.y ?? 0;
            if (typeof value !== 'number') return label;
            if (value >= 1_000_000) return `${label}: ${(value / 1_000_000).toFixed(1)}M`;
            if (value >= 1_000) return `${label}: ${(value / 1_000).toFixed(1)}K`;
            return `${label}: ${value.toFixed(2)}`;
          }
        }
      },
      annotation: {
        annotations: {
          activeBin: {
            type: 'line',
            scaleID: 'x',
            value: 'Bin 0 ($1.0000)',
            borderColor: 'rgba(239, 68, 68, 0.9)',
            borderWidth: 2,
            borderDash: [4, 4],
            label: {
              display: true,
              content: 'Active Bin',
              position: 'end',
              backgroundColor: 'rgba(239, 68, 68, 0.9)',
              color: '#ffffff',
              padding: 4
            }
          }
        }
      }
    }
  }
};
```

## Bid-Ask strategy – liquidity on the edges

Placing liquidity around the range boundaries supports large directional trades and hedged market-making. The middle bins stay light, so the position harvests wider spread swings but earns fewer fees while price lingers near the centre.

```chart
const bidAskStrategyChart = {
  type: 'bar',
  data: {
    labels: [
      'Bin -10 ($0.9901)',
      'Bin -9 ($0.9910)',
      'Bin -8 ($0.9920)',
      'Bin -7 ($0.9930)',
      'Bin -6 ($0.9940)',
      'Bin -5 ($0.9950)',
      'Bin -4 ($0.9960)',
      'Bin -3 ($0.9970)',
      'Bin -2 ($0.9980)',
      'Bin -1 ($0.9990)',
      'Bin 0 ($1.0000)',
      'Bin 1 ($1.0010)',
      'Bin 2 ($1.0020)',
      'Bin 3 ($1.0030)',
      'Bin 4 ($1.0040)',
      'Bin 5 ($1.0050)',
      'Bin 6 ($1.0060)',
      'Bin 7 ($1.0070)',
      'Bin 8 ($1.0080)',
      'Bin 9 ($1.0090)',
      'Bin 10 ($1.0100)'
    ],
    datasets: [
      {
        label: 'Existing Pool Liquidity',
        data: [
          19.99, 46.97, 100.93, 198.24, 355.83, 583.74, 875.21,
          1199.26, 1501.87, 1718.94, 1798.06, 1718.94, 1501.87,
          1199.26, 875.21, 583.74, 355.83, 198.24, 100.93, 46.97,
          19.97
        ],
        backgroundColor: 'rgba(148, 163, 184, 0.55)',
        borderColor: 'rgba(148, 163, 184, 1)',
        borderWidth: 1,
        borderRadius: 2,
        stack: 'liquidity',
        order: 1
      },
      {
        label: 'Bid-Ask Deposit',
        data: [
          799.98, 800, 800, 800, 800, 181.82, 181.82,
          181.82, 181.82, 181.82, 181.82, 181.82, 181.82,
          181.82, 181.82, 181.82, 800, 800, 800, 800, 800
        ],
        backgroundColor: 'rgba(236, 72, 153, 0.75)',
        borderColor: 'rgba(236, 72, 153, 1)',
        borderWidth: 1,
        borderRadius: 2,
        stack: 'liquidity',
        order: 2
      }
    ]
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    layout: {
      padding: { left: 16, right: 24, top: 24, bottom: 16 }
    },
    scales: {
      x: {
        stacked: true,
        title: { display: true, text: 'Bin Index (Price Level)' },
        ticks: { maxRotation: 0, minRotation: 0 }
      },
      y: {
        stacked: true,
        title: { display: true, text: 'Liquidity Depth (Token Units)' },
        ticks: {
          callback: (value) => {
            if (typeof value !== 'number') return value;
            if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
            if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
            return value.toFixed(2);
          }
        }
      }
    },
    plugins: {
      legend: { position: 'top' },
      title: { display: true, text: 'Bid-Ask Strategy: Liquidity on Range Edges' },
      tooltip: {
        callbacks: {
          label(context) {
            const label = context.dataset?.label ?? '';
            const value = context.parsed?.y ?? 0;
            if (typeof value !== 'number') return label;
            if (value >= 1_000_000) return `${label}: ${(value / 1_000_000).toFixed(1)}M`;
            if (value >= 1_000) return `${label}: ${(value / 1_000).toFixed(1)}K`;
            return `${label}: ${value.toFixed(2)}`;
          }
        }
      },
      annotation: {
        annotations: {
          activeBin: {
            type: 'line',
            scaleID: 'x',
            value: 'Bin 0 ($1.0000)',
            borderColor: 'rgba(239, 68, 68, 0.9)',
            borderWidth: 2,
            borderDash: [4, 4],
            label: {
              display: true,
              content: 'Active Bin',
              position: 'end',
              backgroundColor: 'rgba(239, 68, 68, 0.9)',
              color: '#ffffff',
              padding: 4
            }
          }
        }
      }
    }
  }
};
```

## Generating the data programmatically

An executable example lives at `src/examples/visualize_liquidity_strategies.ts`. Running `npx ts-node src/examples/visualize_liquidity_strategies.ts` prints the per-bin allocations alongside the ready-to-use chart objects. This keeps the visualisation in sync with any future strategy presets or pool assumptions.
