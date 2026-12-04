/** A row of light bulbs all the way round `box` (design px, inside an absolutely positioned card),
 * chasing: every third bulb lit in turn. `fast` doubles the chase speed (spinning / bonus). */
export function MarqueeLights({
  box,
  gap,
  fast = false,
  bulbSize = 14,
}: {
  box: { left: number; top: number; width: number; height: number };
  gap: number;
  fast?: boolean;
  bulbSize?: number;
}) {
  const bulbs: { x: number; y: number }[] = [];
  const across = Math.max(2, Math.round(box.width / gap));
  const down = Math.max(2, Math.round(box.height / gap));
  for (let i = 0; i < across; i++) bulbs.push({ x: (box.width * i) / across, y: 0 });
  for (let i = 0; i < down; i++) bulbs.push({ x: box.width, y: (box.height * i) / down });
  for (let i = 0; i < across; i++) bulbs.push({ x: box.width - (box.width * i) / across, y: box.height });
  for (let i = 0; i < down; i++) bulbs.push({ x: 0, y: box.height - (box.height * i) / down });
  const period = fast ? 0.45 : 0.9;
  return (
    <div aria-hidden className="pointer-events-none absolute z-[5]" style={box}>
      <style>{`@keyframes marqueeBulb { 0% { opacity: 1; box-shadow: 0 0 10px 3px rgba(255,214,90,0.9) } 33.34%, 100% { opacity: 0.35; box-shadow: none } }`}</style>
      {bulbs.map((b, i) => (
        <span
          key={i}
          className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            left: b.x,
            top: b.y,
            width: bulbSize,
            height: bulbSize,
            background: "radial-gradient(circle at 40% 35%, #fffbe0 0%, #ffd23f 45%, #b86e00 100%)",
            animation: `marqueeBulb ${period}s steps(1, end) ${-((i % 3) * period) / 3}s infinite`,
          }}
        />
      ))}
    </div>
  );
}
