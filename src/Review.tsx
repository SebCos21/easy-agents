import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import {
  type Diagnosis,
  DIAGNOSE_SCHEMA,
  DIAGNOSE_SYSTEM,
  diagnosePrompt,
  type Evaluation,
  EVALUATE_SCHEMA,
  EVALUATE_SYSTEM,
  evaluatePrompt,
  toDiagnosis,
  toEvaluation,
} from "./lib/ai";
import { buildContent, toDraft } from "./lib/form";
import type { Skill } from "./lib/skills";
import { validate } from "./lib/validate";

const VERDICT = {
  skill: "Está bien como skill",
  subagente: "Convendría un subagente",
  hook: "Convendría un hook",
  "claude-md": "Convendría una línea en CLAUDE.md",
};

interface Props {
  library: string;
  userLevel: boolean;
  skill: Skill;
  skills: Skill[];
  onChanged: () => Promise<void>;
}

/** Evaluación y diagnóstico con IA, solo cuando se pulsa el botón. */
export default function Review({ library, userLevel, skill, skills, onChanged }: Props) {
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [diagnosis, setDiagnosis] = useState<Diagnosis | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState<"" | "evaluar" | "diagnosticar">("");
  const [error, setError] = useState("");
  const [applied, setApplied] = useState(false);

  const others = skills.map((s) => ({ folder: s.folder, description: s.description }));

  async function run(kind: "evaluar" | "diagnosticar", action: () => Promise<void>) {
    setBusy(kind);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  const askClaude = (prompt: string, system: string, schema: string) =>
    invoke<Record<string, unknown>>("ask_claude", { prompt, system, schema });

  const evaluate = () =>
    run("evaluar", async () => {
      setEvaluation(null);
      setApplied(false);
      setEvaluation(toEvaluation(await askClaude(evaluatePrompt(skill, others), EVALUATE_SYSTEM, EVALUATE_SCHEMA)));
    });

  const diagnose = () =>
    run("diagnosticar", async () => {
      setDiagnosis(null);
      const personal = await invoke<string[]>("personal_skills");
      const findings = validate(skill, { personal: userLevel ? [] : personal, others }).map((f) => f.text);
      const prompt = diagnosePrompt(problem, skill, others, findings, personal);
      setDiagnosis(toDiagnosis(await askClaude(prompt, DIAGNOSE_SYSTEM, DIAGNOSE_SCHEMA)));
    });

  const useDescription = (description: string) =>
    run("evaluar", async () => {
      const draft = toDraft(skill.content, skill.folder);
      draft.values.description = description;
      const content = buildContent(skill.content, draft);
      await invoke("save_skill", { library, folder: skill.folder, content, expected: skill.content, name: skill.folder });
      setApplied(true);
      await onChanged();
    });

  return (
    <section className="panel ai">
      <h2>Revisión con IA</h2>
      <p className="muted small">Envía «{skill.folder}» a tu Claude Code y gasta tu cupo. La IA no edita archivos.</p>

      <button className="primary" disabled={busy !== ""} onClick={() => void evaluate()}>
        {busy === "evaluar" ? "Evaluando…" : "Evaluar la skill"}
      </button>

      {evaluation && (
        <div role="status">
          <h3>{VERDICT[evaluation.verdict]}</h3>
          <p>{evaluation.why}</p>
          <h3>Activación: {evaluation.activation}</h3>
          <p>{evaluation.activationWhy}</p>
          {evaluation.phrases.map((p) => (
            <p key={p.text} className="finding">
              <span className={`badge ${p.activates ? "ok" : "warn"}`}>{p.activates ? "✓ Activa" : "⚠ No activa"}</span> «{p.text}»
            </p>
          ))}
          {evaluation.confusions.length > 0 && <h3>Puede confundirse con</h3>}
          {evaluation.confusions.map((c) => (
            <p key={c.skill}>
              <strong>{c.skill}:</strong> {c.why}
            </p>
          ))}
          {evaluation.suggestions.length > 0 && (
            <>
              <h3>Mejoras</h3>
              <ul>
                {evaluation.suggestions.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </>
          )}
          {evaluation.description && (
            <>
              <h3>Descripción propuesta</h3>
              <p className="notice">{evaluation.description}</p>
              <button disabled={busy !== "" || applied || Boolean(skill.problem)} onClick={() => void useDescription(evaluation.description)}>
                {applied ? "✓ Guardada" : "Usar esta descripción"}
              </button>
            </>
          )}
        </div>
      )}

      <h3>Diagnosticar un error</h3>
      <textarea
        rows={3}
        value={problem}
        aria-label="Qué problema tienes"
        placeholder="Pega el error o describe qué pasa: «no aparece», «no se activa», «falla al ejecutar el script»"
        onChange={(e) => setProblem(e.target.value)}
      />
      <button disabled={busy !== "" || !problem.trim()} onClick={() => void diagnose()}>
        {busy === "diagnosticar" ? "Diagnosticando…" : "Diagnosticar"}
      </button>

      {diagnosis && (
        <div role="status">
          <h3>Causa probable (confianza {diagnosis.confidence})</h3>
          <p>{diagnosis.cause}</p>
          <ol>
            {diagnosis.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
      )}
      {error && <p className="error" role="alert">✕ {error}</p>}
    </section>
  );
}
