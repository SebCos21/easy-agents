import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { Choice, Tools } from "./Choice";
import Files from "./Files";
import Generate from "./Generate";
import { buildContent, check, type Draft, type Field, FIELDS, LIMITS, toDraft } from "./lib/form";
import { readFrontmatter, type Skill } from "./lib/skills";

interface Props {
  library: string;
  /** Carpeta del proyecto, si la skill es de proyecto. */
  project?: string;
  /** Sin skill, se crea una nueva. */
  skill?: Skill;
  onCancel: () => void;
  onSaved: (folder: string) => Promise<void>;
  onChanged: () => Promise<void>;
  onDirty: (dirty: boolean) => void;
}

const blank = (): Draft => ({ values: Object.fromEntries(FIELDS.map((f) => [f.key, ""])), body: "" });

export default function Editor({ library, project, skill, onCancel, onSaved, onChanged, onDirty }: Props) {
  // Lo que había al abrir: el backend lo compara antes de sobrescribir.
  const [original] = useState(() => skill?.content ?? "");
  // Con un frontmatter ilegible el formulario perdería datos: se edita el texto entero.
  const [broken] = useState(() => !!skill && !!readFrontmatter(original).problem);
  const [start] = useState(() => (skill && !broken ? toDraft(original, skill.folder) : blank()));
  const [draft, setDraft] = useState(start);
  const [raw, setRaw] = useState(original);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [fileDirty, setFileDirty] = useState(false);
  /** Campo cuya ayuda está abierta. */
  const [helpFor, setHelpFor] = useState("");
  const [agents, setAgents] = useState<string[]>([]);
  useEffect(() => {
    // Sin la lista quedan los agentes integrados.
    invoke<string[]>("agent_names", { project: project ?? null }).then(setAgents, () => setAgents([]));
  }, [project]);

  const dirty = broken ? raw !== original : JSON.stringify(draft) !== JSON.stringify(start);
  useEffect(() => onDirty(dirty || fileDirty), [dirty, fileDirty, onDirty]);

  const { errors, warnings } = broken
    ? { errors: {} as Record<string, string>, warnings: [] }
    : check(draft, skill ? start.values : null);
  const blocked = Object.keys(errors).length > 0 || (!!skill && !dirty);

  async function save() {
    setError("");
    setSaving(true);
    try {
      const content = broken ? raw : buildContent(original, draft);
      // La carpeta solo se renombra si cambias el campo name.
      const name = draft.values.name.trim();
      const folder = !skill ? name : !broken && name !== start.values.name ? name : skill.folder;
      if (skill) await invoke("save_skill", { library, folder: skill.folder, content, expected: original, name: folder });
      else await invoke("create_skill", { library, name: folder, content });
      onDirty(false);
      await onSaved(folder);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  const set = (key: string, value: string) => setDraft({ ...draft, values: { ...draft.values, [key]: value } });

  function input({ key, kind, group, hint, help, example, options, custom, tools }: Field) {
    const value = draft.values[key];
    const limit = key === "name" || key === "description" || key === "compatibility" ? LIMITS[key] : 0;
    const id = `field-${key}`;
    const common = { id, value, placeholder: hint, "aria-invalid": !!errors[key] };
    return (
      <div className="field" key={key}>
        <div className="field-label">
          <span>
            <label htmlFor={id}>
              {key} {group === "required" ? <span className="required">*</span> : <span className="muted small">opcional</span>}
            </label>
            <button
              type="button"
              className="help"
              aria-label={`Qué poner en ${key}`}
              aria-expanded={helpFor === key}
              onClick={() => setHelpFor(helpFor === key ? "" : key)}
            >
              ?
            </button>
          </span>
          {limit > 0 && <span className="muted small">{value.trim().length} / {limit}</span>}
        </div>
        {helpFor === key && (
          <div className="help-text">
            {help}
            <span className="muted small">Ejemplo:</span>
            <pre>{example}</pre>
          </div>
        )}
        {tools ? (
          <Tools id={id} value={value} onChange={(next) => set(key, next)} />
        ) : options ? (
          <Choice
            id={id}
            value={value}
            options={key === "agent" ? [...new Set([...options, ...agents])] : options}
            custom={custom}
            onChange={(next) => set(key, next)}
          />
        ) : kind === "bool" ? (
          <select {...common} onChange={(e) => set(key, e.target.value)}>
            <option value="">Sin definir</option>
            <option value="true">true</option>
            <option value="false">false</option>
          </select>
        ) : kind === "text" && !value.includes("\n") ? (
          <input {...common} onChange={(e) => set(key, e.target.value)} />
        ) : (
          <textarea {...common} rows={3} className={kind === "map" ? "code" : undefined} onChange={(e) => set(key, e.target.value)} />
        )}
        {errors[key] ? <span className="field-error">{errors[key]}</span> : group === "required" && <span className="muted small">{hint}</span>}
      </div>
    );
  }

  const group = (name: Field["group"]) => FIELDS.filter((f) => f.group === name).map(input);
  const filled = (name: Field["group"]) => FIELDS.some((f) => f.group === name && start.values[f.key]);
  const lines = draft.body.split("\n").length;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!blocked) void save();
      }}
    >
      <button type="button" onClick={onCancel}>← Cancelar</button>
      <h1 className="title">{skill ? `Editar ${skill.name}` : "Nueva skill"}</h1>
      {!broken && <p className="muted"><span className="required">*</span> Obligatorio. Lo demás es opcional.</p>}

      <div className="columns">
        <div>
          {broken ? (
            <section className="panel">
              <p className="error">✕ {readFrontmatter(raw).problem ?? "Ya se puede leer. Guarda para usar el formulario."}</p>
              <label className="field-label" htmlFor="raw">SKILL.md completo</label>
              <textarea id="raw" className="code" rows={22} value={raw} onChange={(e) => setRaw(e.target.value)} />
            </section>
          ) : (
            <>
              <Generate draft={draft} onDraft={setDraft} />
              <section className="panel">{group("required")}</section>
              <details className="panel" open={filled("portable")}>
                <summary>Opcionales portables <span className="muted small">sirven también en claude.ai</span></summary>
                {group("portable")}
              </details>
              <details className="panel" open={filled("claude")}>
                <summary>Opcionales de Claude Code <span className="muted small">no sirven para subir a claude.ai</span></summary>
                {group("claude")}
              </details>
              <section className="panel">
                <div className="field-label">
                  <label htmlFor="body">Instrucciones</label>
                  <span className="muted small">{lines} / {LIMITS.lines} líneas</span>
                </div>
                <textarea id="body" className="code" rows={16} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
              </section>
            </>
          )}
        </div>

        <div>
          <section className="panel">
            {warnings.map((w) => (
              <p key={w} className="warning">⚠ {w}</p>
            ))}
            {error && <p className="error" role="alert">✕ {error}</p>}
            <button className="primary wide" disabled={blocked || saving}>Guardar</button>
          </section>
          {skill ? (
            <Files library={library} folder={skill.folder} files={skill.files} onChanged={onChanged} onDirty={setFileDirty} />
          ) : (
            <p className="muted small">Guarda la skill para añadir archivos en scripts/, references/ y assets/.</p>
          )}
        </div>
      </div>
    </form>
  );
}
