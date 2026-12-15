import type { Line } from "./lib/ai";

const MARK = { pides: "›", hace: "·", obtienes: "✓" };

/** Portada animada a partir de un guion. Es una ilustración: la app no ejecuta la skill. */
export default function Scene({ lines, player = false }: { lines: Line[]; player?: boolean }) {
  return (
    <span className={player ? "cover scene player" : "cover scene"}>
      {lines.map((line, i) => (
        <span key={`${i}-${line.text}`} className={`line line${i} ${line.who}`}>
          {MARK[line.who]} {line.text}
        </span>
      ))}
      <span className="scene-tag">Ilustración</span>
    </span>
  );
}
