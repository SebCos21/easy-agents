import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useState } from "react";
import type { Folders } from "./FolderBar";
import {
  AGENT_DIAGNOSE_SYSTEM,
  AGENT_EVALUATE_SCHEMA,
  AGENT_EVALUATE_SYSTEM,
  agentDiagnosePrompt,
  type AgentEvaluation,
  agentEvaluatePrompt,
  toAgentEvaluation,
} from "./lib/agentAi";
import { type Agent, buildAgent, type RawAgent, toAgent, toAgentDraft } from "./lib/agents";
import { type Diagnosis, DIAGNOSE_SCHEMA, toDiagnosis } from "./lib/ai";
import { type Finding, status } from "./lib/validate";
import { validateAgent } from "./lib/validateAgent";
import { LABEL } from "./Validator";

const VERDICT = {
  agente: "Está bien como agente",
  skill: "Convendría una skill",
  "hilo-principal": "Mejor en el hilo principal",
  hook: "Convendría un hook",
  "claude-md": "Convendría una línea en CLAUDE.md",
};

interface Props {
  level: "user" | "project" | "library";
  project?: string;
}

interface Data {
  dir: string;
  agents: Agent[];
  /** Agentes del otro nivel. */
  others: Agent[];
  folders: Record<string, string>;
}

interface Report {
  findings: Finding[];
  official: string[];
  officialError: string;
}

export default function AgentValidator({ level, project }: Props) {
  const [data, setData] = useState<Data | null>(null);
  const [chosen, setChosen] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [evaluation, setEvaluation] = useState<AgentEvaluation | null>(null);
  const [diagnosis, setDiagnosis] = useState<Diagnosis | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState<"" | "validar" | "evaluar" | "diagnosticar">("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const list = async (dir: string) => (await invoke<RawAgent[]>("list_agents", { dir })).map(toAgent);
    const here = level === "user" ? null : (project ?? null);
    const dir = await invoke<string>("agents_dir", { project: here });
    // El otro nivel: desde Usuario, el proyecto elegido; desde Proyecto, el usuario.
    const otherProject = level === "user" ? (project ?? null) : null;
    const others = level === "library" || (level === "user" && !otherProject) ? [] : await list(await invoke<string>("agents_dir", { project: otherProject }));
    const folders = (await invoke<Folders>("list_folders", { library: dir })).items;
    setData({ dir, agents: await list(dir), others, folders });
  }, [level, project]);

  useEffect(() => {
    void load().catch((e) => setError(String(e)));
  }, [load]);

  const agent = data?.agents.find((a) => a.file === chosen) ?? data?.agents[0];
  const context = data ? { peers: data.agents, others: data.others, level: (level === "user" ? "user" : "project") as "user" | "project", folders: data.folders } : {};
  const neighbours = data ? [...data.agents.filter((a) => a.file !== agent?.file), ...data.others] : [];

  async function run(kind: "validar" | "evaluar" | "diagnosticar", action: () => Promise<void>) {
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

  const askClaude = (prompt: string, system: string, schema: string) => invoke<Record<string, unknown>>("ask_claude", { prompt, system, schema });

  const validate = () =>
    run("validar", async () => {
      const next: Report = { findings: validateAgent(agent!, context), official: [], officialError: "" };
      try {
        next.official = await invoke<string[]>("official_validate_agent", { dir: data!.dir, file: agent!.file });
      } catch (e) {
        next.officialError = String(e);
      }
      setReport(next);
    });

  const evaluate = () =>
    run("evaluar", async () => {
      setEvaluation(null);
      const prompt = agentEvaluatePrompt(agent!.file, agent!.content, neighbours);
      setEvaluation(toAgentEvaluation(await askClaude(prompt, AGENT_EVALUATE_SYSTEM, AGENT_EVALUATE_SCHEMA)));
    });

  const diagnose = () =>
    run("diagnosticar", async () => {
      setDiagnosis(null);
      const findings = validateAgent(agent!, context).map((f) => f.text);
      const prompt = agentDiagnosePrompt(problem, agent!.file, agent!.content, findings, neighbours);
      setDiagnosis(toDiagnosis(await askClaude(prompt, AGENT_DIAGNOSE_SYSTEM, DIAGNOSE_SCHEMA)));
    });

  const useDescription = (description: string) =>
    run("evaluar", async () => {
      const draft = toAgentDraft(agent!.content, agent!.name);
      draft.values.description = description;
      const content = buildAgent(agent!.content, draft);
      await invoke("save_agent", { dir: data!.dir, file: agent!.file, content, expected: agent!.content, name: null });
      setEvaluation((e) => e && { ...e, description: "" });
      setReport(null);
      await load();
    });

  if (!data) return error ? <p className="error">✕ {error}</p> : <p className="muted">Leyendo…</p>;
  if (!agent) return <p className="muted">No hay agentes en este nivel.</p>;

  const overall = report && (status(report.findings) === "ok" && report.official.length > 0 ? "warn" : status(report.findings));

  return (
    <>
      <div className="row filters">
        <select
          value={agent.file}
          aria-label="Agente"
          disabled={busy !== ""}
          onChange={(e) => {
            setChosen(e.target.value);
            setReport(null);
            setEvaluation(null);
            setDiagnosis(null);
            setProblem("");
            setError("");
          }}
        >
          {data.agents.map((a) => (
            <option key={a.file} value={a.file}>{a.name} · {a.file}</option>
          ))}
        </select>
        <button className="primary" disabled={busy !== ""} onClick={() => void validate()}>
          {busy === "validar" ? "Validando…" : "Validar"}
        </button>
      </div>
      {error && <p className="error" role="alert">✕ {error}</p>}

      {report && overall && (
        <section className="panel">
          <h2>
            {agent.name} <span className={`badge ${overall}`}>{LABEL[overall]}</span>
          </h2>
          {report.findings.map((f) => (
            <div className="finding" key={f.text}>
              <span className={`badge ${f.level}`}>{f.level === "error" ? "✕ Error" : "⚠ Aviso"}</span>
              <span>
                {f.text}
                <br />
                <span className="muted small">{f.fix}</span>
              </span>
            </div>
          ))}
          {report.findings.length === 0 && <p>Las reglas locales no encontraron nada.</p>}
          <h3>Validador oficial</h3>
          {report.officialError ? (
            <p className="muted">No se pudo ejecutar: {report.officialError}</p>
          ) : report.official.length === 0 ? (
            <p>✓ Sin errores ni avisos.</p>
          ) : (
            report.official.map((m) => (
              <p key={m} className="finding">{m}</p>
            ))
          )}
        </section>
      )}

      <section className="panel ai">
        <h2>Revisión con IA</h2>
        <p className="muted small">Envía «{agent.name}» a tu Claude Code y gasta tu cupo. La IA no edita archivos.</p>
        <button className="primary" disabled={busy !== ""} onClick={() => void evaluate()}>
          {busy === "evaluar" ? "Evaluando…" : "Evaluar el agente"}
        </button>
        {evaluation && (
          <div role="status">
            <h3>{VERDICT[evaluation.verdict]}</h3>
            <p>{evaluation.why}</p>
            <h3>Delegación: {evaluation.delegation}</h3>
            <p>{evaluation.delegationWhy}</p>
            {evaluation.risks.length > 0 && <h3>Riesgos</h3>}
            <ul>
              {evaluation.risks.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            {evaluation.suggestions.length > 0 && <h3>Mejoras</h3>}
            <ul>
              {evaluation.suggestions.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
            {evaluation.description && (
              <>
                <h3>Descripción propuesta</h3>
                <p className="notice">{evaluation.description}</p>
                <button disabled={busy !== "" || !!agent.problem} onClick={() => void useDescription(evaluation.description)}>
                  Usar esta descripción
                </button>
              </>
            )}
          </div>
        )}

        <h3>Diagnosticar un problema</h3>
        <textarea
          rows={3}
          value={problem}
          aria-label="Qué problema tienes"
          placeholder="Claude nunca delega en este agente"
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
      </section>
    </>
  );
}
