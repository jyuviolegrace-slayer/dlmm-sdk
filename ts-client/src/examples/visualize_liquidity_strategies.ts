import { buildDlmmLiquidityStrategyCharts } from "../visualizations/dlmmLiquidityStrategiesChart";

const charts = buildDlmmLiquidityStrategyCharts();

charts.forEach(({ strategy, chart, depositByBin, labels }) => {
  const allocationTable = labels.map((label, idx) => ({
    label,
    deposit: depositByBin[idx],
  }));

  console.log(`\n${strategy} Strategy`);
  console.log("Deposit allocation per bin:");
  console.table(allocationTable);
  console.log("Chart configuration:");
  console.log(JSON.stringify(chart, null, 2));
});
