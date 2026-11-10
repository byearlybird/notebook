import { LineChart } from "@studio/ui";

export function WithBand() {
  return (
    <div className="w-96">
      <LineChart
        aria-label="Daily average fullness"
        values={[7.5, 8, null, 7, 6.5, 7, 6, null, null, 6.5, 6, 7, 6.5, 6]}
        min={1}
        max={10}
        ticks={[1, 4, 7, 10]}
        band={[6, 7]}
        startLabel="Nov 1"
        endLabel="Nov 14"
      />
    </div>
  );
}

/** Too many points to dot each, so only the ones with no line to sit on are drawn */
export function Sparse() {
  const values = Array.from({ length: 90 }, (_, day) => {
    if (day > 60 && day < 70) return 7 - (day % 3);
    return day % 6 === 0 ? 5 + (day % 4) : null;
  });
  return (
    <div className="w-96">
      <LineChart
        aria-label="Daily average fullness over 90 days"
        values={values}
        min={1}
        max={10}
        ticks={[1, 4, 7, 10]}
        band={[6, 7]}
        startLabel="Aug 12"
        endLabel="Nov 9"
      />
    </div>
  );
}
