import { useState } from "react";
import { formatTools, KNOWN_TOOLS, parseTools, TOOL_GROUPS } from "./lib/tools";

interface ChoiceProps {
  id: string;
  value: string;
  options: string[];
  /** Permite escribir un valor que no está en la lista. */
  custom?: boolean;
  onChange: (value: string) => void;
}

const OTHER = "__otro";

export function Choice({ id, value, options, custom, onChange }: ChoiceProps) {
  const [writing, setWriting] = useState(false);
  const unknown = value !== "" && !options.includes(value);
  const other = custom && (writing || unknown);
  return (
    <>
      <select
        id={id}
        value={other ? OTHER : value}
        onChange={(e) => {
          setWriting(e.target.value === OTHER);
          onChange(e.target.value === OTHER ? "" : e.target.value);
        }}
      >
        <option value="">Sin definir</option>
        {options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
        {/* Un valor que ya estaba en el archivo se conserva. */}
        {unknown && !custom && <option value={value}>{value}</option>}
        {custom && <option value={OTHER}>Otro ID…</option>}
      </select>
      {other && <input aria-label="ID del modelo" value={value} placeholder="claude-…" onChange={(e) => onChange(e.target.value)} />}
    </>
  );
}

export function Tools({ id, value, separator, onChange }: { id: string; value: string; separator?: string; onChange: (value: string) => void }) {
  const tools = parseTools(value);
  const extra = tools.filter((t) => !KNOWN_TOOLS.includes(t));
  const [typed, setTyped] = useState(() => extra.join(" "));
  // Si el valor cambió desde fuera (IA o «Deshacer»), manda el valor.
  const text = parseTools(typed).filter((t) => !KNOWN_TOOLS.includes(t)).join("\n") === extra.join("\n") ? typed : extra.join(" ");

  const write = (next: string[]) => onChange(formatTools([...new Set(next)], value, separator));

  return (
    <div id={id}>
      {TOOL_GROUPS.map(([label, names]) => (
        <fieldset key={label} className="tools">
          <legend className="muted small">{label}</legend>
          {names.map((name) => (
            <label key={name}>
              <input
                type="checkbox"
                checked={tools.includes(name)}
                onChange={(e) => write(e.target.checked ? [...tools, name] : tools.filter((t) => t !== name))}
              />
              {name}
            </label>
          ))}
        </fieldset>
      ))}
      <input
        aria-label="MCP y otras reglas"
        value={text}
        placeholder="MCP y otras reglas: mcp__servidor__herramienta Bash(git add *)"
        onChange={(e) => {
          setTyped(e.target.value);
          write([...tools.filter((t) => KNOWN_TOOLS.includes(t)), ...parseTools(e.target.value)]);
        }}
      />
    </div>
  );
}
