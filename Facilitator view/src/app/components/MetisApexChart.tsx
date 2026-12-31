import { useEffect, useRef, useState } from "react";
import ApexCharts, { type ApexOptions } from "apexcharts";

export interface MetisApexChartProps {
  options: ApexOptions;
  height?: number;
  className?: string;
}

function isDarkThemeActive(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.getAttribute("data-bs-theme") === "dark";
}

export function MetisApexChart({
  options,
  height = 280,
  className = "",
}: MetisApexChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dark, setDark] = useState<boolean>(isDarkThemeActive);
  const serialized = JSON.stringify(options);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const observer = new MutationObserver(() => {
      setDark(isDarkThemeActive());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-bs-theme"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const mergedOptions: ApexOptions = {
      ...options,
      theme: { mode: dark ? "dark" : "light", ...options.theme },
      chart: {
        fontFamily: '"Roobert", "Inter Variable", "Inter", "Helvetica Neue", Helvetica, Arial, sans-serif',
        background: "transparent",
        foreColor: dark ? "#a1a1aa" : "#566a7f",
        toolbar: { show: false },
        animations: { enabled: true, speed: 300 },
        ...options.chart,
        width: "100%",
        height,
      },
      grid: {
        ...options.grid,
        borderColor: dark ? "#27272a" : "#dfe3ea",
      },
    };

    const chart = new ApexCharts(el, mergedOptions);
    void chart.render();

    return () => {
      chart.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serialized, height, dark]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ minHeight: height, width: "100%", overflow: "hidden" }}
    />
  );
}
