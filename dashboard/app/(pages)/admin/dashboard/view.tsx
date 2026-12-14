"use client";

import { renderChart } from "@/app/renderChart";
import { from } from "@/app/utils";
import { useMemo, useSyncExternalStore } from "react";

function subscribePosition(onChange: () => void) {
  let timeout: ReturnType<typeof setTimeout>;
  const onResize = () => {
    clearTimeout(timeout);
    timeout = setTimeout(onChange, 100);
  };
  window.addEventListener("resize", onResize);
  return () => {
    window.removeEventListener("resize", onResize);
    clearTimeout(timeout);
  };
}

const getPosition = () => from("tablet") ? "bottom" : "right";
const getServerPosition = () => "right";

export default function DashboardView({
  translations,
  charts,
}: Readonly<{ translations: Record<string, any>; charts: Record<string, any> }>) {
  const position = useSyncExternalStore(subscribePosition, getPosition, getServerPosition);
  const useCharts = useMemo(() => Object.fromEntries(
    Object.entries(charts).map(([key, chart]) => [
      key,
      chart?.options?.legend
        ? { ...chart, options: { ...chart.options, legend: { ...chart.options.legend, position } } }
        : chart,
    ])
  ), [charts, position]);

  return (
    <div className="dashboard-view">
      {Object.keys(useCharts).map((key) => {
        const chart = useCharts[key];
        const className = `chart ${chart.type}-chart`;
        return (
          <div key={key} className={className}>
            {renderChart(chart, key)}
          </div>
        );
      })}
    </div>
  );
}
