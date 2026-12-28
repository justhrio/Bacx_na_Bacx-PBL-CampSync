import { useEffect, useRef } from "react";
import ApexCharts, { type ApexOptions } from "apexcharts";

export interface MetisApexChartProps {
  options: ApexOptions;
  height?: number;
  className?: string;
}

export function MetisApexChart({
  options,
  height = 280,
  className = "",
}: MetisApexChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const serialized = JSON.stringify(options);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const mergedOptions: ApexOptions = {
      ...options,
      chart: {
        fontFamily: '"Inter Variable", Inter, -apple-system, BlinkMacSystemFont, sans-serif',
        toolbar: { show: false },
        animations: { enabled: true, speed: 350 },
        ...options.chart,
        width: "100%",
        height,
      },
    };

    const chart = new ApexCharts(el, mergedOptions);
    void chart.render();

    return () => {
      chart.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serialized, height]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ minHeight: height, width: "100%", overflow: "hidden" }}
    />
  );
}
