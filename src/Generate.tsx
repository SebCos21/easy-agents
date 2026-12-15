import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import type { Draft } from "./lib/form";
import { applyAnswer, buildPrompt, SCHEMA, SYSTEM } from "./lib/generate";

/** Rellena el formulario a partir de un mensaje. No guarda nada: tú revisas y guardas. */
export interface Generator {
  placeholder: string;
  system: string;
  schema: string;
  prompt: (request: string, draft: Draft) => string;
  apply: (request: string, draft: Draft, answer: Record<string, unknown>) => { draft: Draft; changed: string[] };
}

const SKILL: Generator = {
  placeholder: "Una skill que busque las empresas que venden lo mismo que mi producto y las compare",
  system: SYSTEM,
  schema: SCHEMA,
  prompt: buildPrompt,
  apply: (_, draft, answer) => applyAnswer(draft, answer),
};

export default function Generate({ draft, onDraft, generator = SKILL }: { draft: Draft; onDraft: (draft: Draft) => void; generator?: Generator }) {
  const [request, setRequest] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ previous: Draft; changed: string[] } | null>(null);

  async function generate() {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const answer = await invoke<Record<string, unknown>>("ask_claude", {
        prompt: generator.prompt(request, draft),
        system: generator.system,
        schema: generator.schema,
      });
      const applied = generator.apply(request, draft, answer);
      onDraft(applied.draft);
      setResult({ previous: draft, changed: applied.changed });
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel ai">
      <h2>Crear con IA</h2>
      <p className="muted small">
        Describe lo que quieres. Se envía a tu Claude Code junto con lo ya escrito y gasta tu cupo. Puedes editar todo antes de guardar.
      </p>
      <textarea
        rows={3}
        value={request}
        aria-label="Qué quieres que haga"
        placeholder={generator.placeholder}
        onChange={(e) => setRequest(e.target.value)}
      />
      <div className="row">
        <button type="button" className="primary" disabled={busy || !request.trim()} onClick={() => void generate()}>
          {busy ? "Generando…" : "Generar"}
        </button>
        {result && (
          <button
            type="button"
            onClick={() => {
              onDraft(result.previous);
              setResult(null);
            }}
          >
            Deshacer
          </button>
        )}
      </div>
      {error && <p className="error" role="alert">✕ {error}</p>}
      {result && (
        <p className="notice" role="status">
          {result.changed.length > 0 ? `Cambió: ${result.changed.join(", ")}. Revísalo antes de guardar.` : "No hubo cambios."}
        </p>
      )}
    </section>
  );
}
