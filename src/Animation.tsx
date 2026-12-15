import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { evaluatePrompt, type Line, MAX_LINE, parseScript, SCRIPT_SCHEMA, SCRIPT_SYSTEM, toLines } from "./lib/ai";
import type { Skill } from "./lib/skills";
import Scene from "./Scene";

interface Props {
  skill: Skill;
  /** Guarda el guion como portada. */
  onSave: (script: string) => Promise<void>;
}

/** La IA propone el guion; tú lo revisas y lo guardas. */
export default function Animation({ skill, onSave }: Props) {
  const saved = skill.cover?.script;
  const [lines, setLines] = useState<Line[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function generate() {
    setBusy(true);
    setError("");
    try {
      const answer = await invoke<Record<string, unknown>>("ask_claude", {
        prompt: evaluatePrompt(skill, []),
        system: SCRIPT_SYSTEM,
        schema: SCRIPT_SCHEMA,
      });
      const next = toLines(answer);
      if (next.length === 0) throw "La IA no devolvió un guion. Inténtalo otra vez.";
      setLines(next);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function save(next: Line[]) {
    await onSave(JSON.stringify({ lines: next.filter((l) => l.text.trim()) }));
    setLines(null);
  }

  if (!lines) {
    return (
      <>
        <div className="row">
          <button disabled={busy} onClick={() => void generate()}>
            {busy ? "Generando…" : saved ? "Generar otra animación" : "Generar animación"}
          </button>
          {saved && <button onClick={() => setLines(parseScript(saved))}>Editar guion</button>}
        </div>
        <p className="muted small">«Generar» usa tu Claude Code y gasta tu cupo.</p>
        {error && <p className="error" role="alert">✕ {error}</p>}
      </>
    );
  }

  return (
    <div className="script">
      {lines.map((line, i) => (
        <label key={i}>
          <span className="muted small">{line.who}</span>
          <input
            value={line.text}
            maxLength={MAX_LINE}
            onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, text: e.target.value } : l)))}
          />
        </label>
      ))}
      <Scene lines={lines} player />
      <div className="row">
        <button className="primary" disabled={!lines.some((l) => l.text.trim())} onClick={() => void save(lines)}>
          Guardar portada
        </button>
        <button onClick={() => setLines(null)}>Descartar</button>
      </div>
    </div>
  );
}
