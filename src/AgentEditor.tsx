import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { Choice, Tools } from "./Choice";
import Generate from "./Generate";
import { AGENT_SCHEMA, AGENT_SYSTEM, agentPrompt, guardAnswer } from "./lib/agentAi";
import { applyAnswer } from "./lib/generate";
import { type Agent, AGENT_FIELDS, buildAgent, checkAgent, COLORS, isProactive, setProactive, TEMPLATE, toAgentDraft, TOOL_TEMPLATES } from "./lib/agents";
import type { Draft, Field } from "./lib/form";
import { readFrontmatter } from "./lib/skills";

interface Props {
  dir: string;
  /** Sin agente, se crea uno nuevo. */
  agent?: Agent;
  /** Carpeta donde está o entrará; vacía si no tiene. */
  folder: string;
  /** Colores ocupados en la carpeta: color y quién lo usa. */
  taken: Record<string, string>;
  onCancel: () => void;
  onSaved: (file: string) => Promise<void>;
  onDirty: (dirty: boolean) => void;
}

const blank = (): Draft => ({ values: Object.fromEntries(AGENT_FIELDS.map((f) => [f.key, ""])), body: TEMPLATE });

export default function AgentEditor({ dir, agent, folder, taken, onCancel, onSaved, onDirty }: Props) {
  const [original] = useState(() => agent?.content ?? "");
  // Con un frontmatter ilegible el formulario perdería datos: se edita el texto entero.
  const [broken] = useState(() => !!agent && !!readFrontmatter(original).problem);
  const [start] = useState(() => (agent && !broken ? toAgentDraft(original, agent.name) : blank()));
  const [draft, setDraft] = useState(start);
  const [raw, setRaw] = useState(original);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [helpFor, setHelpFor] = useState("");

  const dirty = broken ? raw !== original : JSON.stringify(draft) !== JSON.stringify(start);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const { errors, warnings } = broken
    ? { errors: {} as Record<string, string>, warnings: [] }
    : checkAgent(draft, agent ? start.values : null, taken);
  const blocked = Object.keys(errors).length > 0 || (!!agent && !dirty);
  const set = (key: string, value: string) => setDraft({ ...draft, values: { ...draft.values, [key]: value } });

  async function save() {
    setError("");
    setSaving(true);
    try {
      const content = broken ? raw : buildAgent(original, draft);
      const name = draft.values.name.trim();
      // El archivo solo se renombra si cambias el campo name.
      const file = agent
        ? await invoke<string>("save_agent", { dir, file: agent.file, content, expected: original, name: !broken && name !== start.values.name ? name : null })
        : await invoke<string>("create_agent", { dir, name, content });
      onDirty(false);
      await onSaved(file);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  function control({ key, kind, hint, options, custom, tools }: Field, id: string) {
    const value = draft.values[key];
    if (key === "color") {
      return (
        <div id={id}>
          <div className="swatches" role="group" aria-label="Color">
            {Object.entries(COLORS).map(([name, hex]) => (
              <button
                type="button"
                key={name}
                className="swatch"
                style={{ background: hex }}
                aria-label={name}
                aria-pressed={value === name}
                title={taken[name] ? `Lo usa «${taken[name]}» en esta carpeta` : name}
                disabled={!!taken[name] && value !== name}
                onClick={() => set(key, value === name ? "" : name)}
              />
            ))}
          </div>
          <span className="muted small">
            {value || "Sin color"}
            {folder ? ` · los apagados ya se usan en «${folder}»` : " · sin carpeta no se comprueba si se repite"}
          </span>
        </div>
      );
    }
    if (tools) return <Tools id={id} value={value} separator=", " onChange={(next) => set(key, next)} />;
    if (options) return <Choice id={id} value={value} options={options} custom={custom} onChange={(next) => set(key, next)} />;
    if (kind === "bool") {
      return (
        <select id={id} value={value} onChange={(e) => set(key, e.target.value)}>
          <option value="">Sin definir</option>
          <option value="true">true</option>
          <option value="false">false</option>
        </select>
      );
    }
    const common = { id, value, placeholder: hint, "aria-invalid": !!errors[key] };
    return ["long", "map", "yaml"].includes(kind) || value.includes("\n") ? (
      <textarea {...common} rows={key === "description" ? 5 : 3} className={kind === "text" || kind === "long" ? undefined : "code"} onChange={(e) => set(key, e.target.value)} />
    ) : (
      <input {...common} onChange={(e) => set(key, e.target.value)} />
    );
  }

  function row(def: Field) {
    const { key, group, help, example } = def;
    const id = `field-${key}`;
    return (
      <div className="field" key={key}>
        <div className="field-label">
          <span>
            <label htmlFor={id}>
              {key} {group === "required" ? <span className="required">*</span> : <span className="muted small">opcional</span>}
            </label>
            <button type="button" className="help" aria-label={`Qué poner en ${key}`} aria-expanded={helpFor === key} onClick={() => setHelpFor(helpFor === key ? "" : key)}>
              ?
            </button>
          </span>
        </div>
        {helpFor === key && (
          <div className="help-text">
            {help}
            <span className="muted small">Ejemplo:</span>
            <pre>{example}</pre>
          </div>
        )}
        {key === "tools" && (
          <div className="row">
            {TOOL_TEMPLATES.map(([label, list]) => (
              <button type="button" key={label} onClick={() => set(key, list)}>
                {label}
              </button>
            ))}
          </div>
        )}
        {control(def, id)}
        {key === "description" && (
          <label className="inline">
            <input type="checkbox" checked={isProactive(draft.values.description)} onChange={(e) => set("description", setProactive(draft.values.description, e.target.checked))} />
            Que Claude lo use sin pedirlo (añade «Use proactively»)
          </label>
        )}
        {errors[key] && <span className="field-error">{errors[key]}</span>}
      </div>
    );
  }

  const group = (name: Field["group"]) => AGENT_FIELDS.filter((f) => f.group === name).map(row);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!blocked) void save();
      }}
    >
      <button type="button" onClick={onCancel}>← Cancelar</button>
      <h1 className="title">{agent ? `Editar ${agent.name}` : "Nuevo agente"}</h1>
      {!broken && <p className="muted"><span className="required">*</span> Obligatorio. Lo demás es opcional.</p>}

      <div className="columns">
        <div>
          {broken ? (
            <section className="panel">
              <p className="error">✕ {readFrontmatter(raw).problem ?? "Ya se puede leer. Guarda para usar el formulario."}</p>
              <label className="field-label" htmlFor="raw">Archivo completo</label>
              <textarea id="raw" className="code" rows={22} value={raw} onChange={(e) => setRaw(e.target.value)} />
            </section>
          ) : (
            <>
              <Generate
                draft={draft}
                onDraft={setDraft}
                generator={{
                  placeholder: "Un agente que revise mis cambios antes de hacer commit",
                  system: AGENT_SYSTEM,
                  schema: AGENT_SCHEMA,
                  prompt: agentPrompt,
                  apply: (request, current, answer) => applyAnswer(current, guardAnswer(answer, request, Object.keys(taken)), AGENT_FIELDS),
                }}
              />
              <section className="panel">{group("required")}</section>
              <section className="panel">{group("portable")}</section>
              <details className="panel" open={AGENT_FIELDS.some((f) => f.group === "claude" && start.values[f.key])}>
                <summary>Opciones avanzadas</summary>
                {group("claude")}
              </details>
              <section className="panel">
                <div className="field-label">
                  <label htmlFor="body">Indicación del sistema <span className="required">*</span></label>
                </div>
                <textarea id="body" className="code" rows={16} aria-invalid={!!errors.body} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
                <span className="muted small">Define un formato de salida: es lo que más ayuda a que el agente sepa cuándo terminar.</span>
                {errors.body && <p className="field-error">{errors.body}</p>}
              </section>
            </>
          )}
        </div>

        <div>
          <section className="panel">
            {warnings.map((w) => (
              <p key={w} className="warning">⚠ {w}</p>
            ))}
            {errors.color && <p className="field-error">{errors.color}</p>}
            {error && <p className="error" role="alert">✕ {error}</p>}
            <button className="primary wide" disabled={blocked || saving}>Guardar</button>
          </section>
        </div>
      </div>
    </form>
  );
}
