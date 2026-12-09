export function formatCompactCount(value?: number): string | undefined {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }

  if (value < 1_000) {
    return `${Math.round(value)}`;
  }

  if (value < 1_000_000) {
    const thousands = value / 1_000;
    const formatted =
      value >= 100_000 ? `${Math.round(thousands)}` : thousands.toFixed(1).replace(/\.0$/, "");
    return `${formatted}K`;
  }

  const millions = value / 1_000_000;
  const formatted =
    value >= 100_000_000 ? `${Math.round(millions)}` : millions.toFixed(1).replace(/\.0$/, "");
  return `${formatted}M`;
}
