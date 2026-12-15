import { invoke } from "@tauri-apps/api/core";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import logoDark from "../assets/logo-oscuro.svg";
import logoLight from "../assets/logo-claro.svg";
import Cover, { playCover } from "./Cover";
import Detail from "./Detail";
import Editor from "./Editor";
import Import from "./Import";
import Validator, { LABEL } from "./Validator";
import { filterSkills, type RawSkill, type Skill, toSkill } from "./lib/skills";
import { type Status, status, validate } from "./lib/validate";

const STORAGE_KEY = "biblioteca";

export default function App() {
  const [library, setLibrary] = useState(() => localStorage.getItem(STORAGE_KEY));
  const [skills, setSkills] = useState<Skill[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState("");
  const [tag, setTag] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [section, setSection] = useState<"catalog" | "import" | "validator">("catalog");
  const [state, setState] = useState<Status | "">("");
  /** "new" crea; "edit" edita la skill seleccionada. */
  const [editing, setEditing] = useState<"new" | "edit" | null>(null);
  const dirty = useRef(false);
  const setDirty = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);

  const load = useCallback(async (path: string) => {
    setLoading(true);
    setError("");
    try {
      const raw = await invoke<RawSkill[]>("list_skills", { library: path });
      setSkills(raw.map(toSkill).sort((a, b) => a.name.localeCompare(b.name, "es")));
    } catch (e) {
      setSkills([]);
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (library) void load(library);
  }, [library, load]);

  const tags = [...new Set(skills.flatMap((s) => s.tags))].sort((a, b) => a.localeCompare(b, "es"));
  const activeTag = tags.includes(tag) ? tag : "";
  // Estado rápido de cada skill: reglas locales sin leer scripts.
  const states = useMemo(
    () => new Map(skills.map((s) => [s.folder, status(validate({ ...s, problem: s.content ? undefined : s.problem }))])),
    [skills],
  );
  const folders = state ? new Set(skills.filter((s) => states.get(s.folder) === state).map((s) => s.folder)) : undefined;
  const visible = filterSkills(skills, { text, tag: activeTag, folders });
  const current = skills.find((s) => s.folder === selected);

  /** Ejecuta un cambio en el backend y vuelve a leer la biblioteca. */
  async function change(command: string, args: Record<string, unknown>) {
    if (!library) return;
    setActionError("");
    try {
      await invoke(command, { library, ...args });
      await load(library);
    } catch (e) {
      setActionError(String(e));
    }
  }

  async function chooseCover(folder: string) {
    const source = await open({
      title: "Portada de la skill",
      filters: [{ name: "Video o imagen", extensions: ["mp4", "webm", "gif", "png", "jpg", "jpeg", "webp"] }],
    });
    if (source) await change("set_cover", { folder, source });
  }

  /** Lanza una acción y muestra su resultado o su error. */
  async function act(action: () => Promise<string | void>) {
    setActionError("");
    setNotice("");
    try {
      setNotice((await action()) || "");
    } catch (e) {
      setActionError(String(e));
    }
  }

  function copyToRepo(folder: string) {
    void act(async () => {
      const repo = await open({ directory: true, title: "Repositorio de destino" });
      if (!repo) return;
      const exists = await invoke<boolean>("repo_has_skill", { repo, folder });
      if (exists) {
        const replace = await ask(`El repositorio ya tiene «${folder}». La actual se enviará a la papelera. ¿Reemplazarla?`, {
          title: "Reemplazar skill",
          kind: "warning",
        });
        if (!replace) return;
      }
      const target = await invoke<string>("copy_to_repo", { library, folder, repo, overwrite: exists });
      return `Copiada en ${target}`;
    });
  }

  function exportZip(folder: string) {
    void act(async () => {
      const destination = await save({
        title: "Exportar skill",
        defaultPath: `${folder}.zip`,
        filters: [{ name: "Archivo zip", extensions: ["zip"] }],
      });
      if (!destination) return;
      await invoke("export_skill", { library, folder, destination });
      return `Exportada en ${destination}`;
    });
  }

  /** Si hay cambios sin guardar, pregunta antes de perderlos. */
  async function canLeave() {
    if (!dirty.current) return true;
    const leave = await ask("Hay cambios sin guardar. ¿Descartarlos?", { title: "easy-agents", kind: "warning" });
    if (leave) dirty.current = false;
    return leave;
  }

  useEffect(() => {
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      if (!(await canLeave())) event.preventDefault();
    });
    return () => void unlisten.then((stop) => stop());
  }, []);

  async function go(view: "catalog" | "import" | "validator") {
    if (await canLeave()) show(view);
  }

  function deleteSkill(folder: string) {
    void act(async () => {
      const sure = await ask(`«${folder}» se enviará a la papelera. ¿Eliminarla?`, { title: "Eliminar skill", kind: "warning" });
      if (!sure) return;
      await invoke("delete_skill", { library, folder });
      setSelected(null);
      if (library) await load(library);
      return `«${folder}» está en la papelera`;
    });
  }

  function show(view: "catalog" | "import" | "validator") {
    setEditing(null);
    setSection(view);
    // El validador abre la skill que estabas viendo.
    if (view !== "validator") setSelected(null);
    setActionError("");
    setNotice("");
  }

  async function chooseLibrary() {
    const path = await open({ directory: true, title: "Carpeta de tu biblioteca de skills" });
    if (!path || !(await canLeave())) return;
    localStorage.setItem(STORAGE_KEY, path);
    show("catalog");
    if (path === library) void load(path);
    else setLibrary(path);
  }

  return (
    <>
      <nav>
        <picture>
          <source srcSet={logoDark} media="(prefers-color-scheme: dark)" />
          <img src={logoLight} alt="easy-agents" />
        </picture>
        <button aria-current={section === "catalog"} onClick={() => void go("catalog")}>
          Skills
        </button>
        <button aria-current={section === "import"} disabled={!library} onClick={() => void go("import")}>
          Subir
        </button>
        <button aria-current={section === "validator"} disabled={!library} onClick={() => void go("validator")}>
          Validador
        </button>
        <span className="soon">Agentes · pronto</span>
      </nav>
      <main>
        {actionError && <p className="error" role="alert">✕ {actionError}</p>}
        {notice && <p className="notice" role="status">✓ {notice}</p>}
        {library && (editing === "new" || (editing === "edit" && current)) ? (
          <Editor
            key={editing === "new" ? "nueva" : current!.folder}
            library={library}
            skill={editing === "edit" ? current : undefined}
            onDirty={setDirty}
            onChanged={() => load(library)}
            onCancel={() =>
              void canLeave().then((leave) => {
                if (leave) setEditing(null);
              })
            }
            onSaved={async (folder) => {
              await load(library);
              setSelected(folder);
              setEditing(null);
              setNotice("Guardada");
            }}
          />
        ) : section === "validator" && library ? (
          <Validator library={library} skills={skills} initial={selected ?? ""} onChanged={() => load(library)} />
        ) : section === "import" && library ? (
          <Import library={library} existing={skills.map((s) => s.folder)} onImported={() => load(library)} />
        ) : current ? (
          <Detail
            key={current.folder}
            skill={current}
            onBack={() => show("catalog")}
            onEdit={() => {
              setNotice("");
              setEditing("edit");
            }}
            onDelete={() => deleteSkill(current.folder)}
            onCopy={() => copyToRepo(current.folder)}
            onExport={() => exportZip(current.folder)}
            onTags={(list) => void change("set_tags", { folder: current.folder, tags: list })}
            onChooseCover={() => void chooseCover(current.folder)}
            onRemoveCover={() => void change("remove_cover", { folder: current.folder })}
            onSaveScript={(script) => change("set_cover_script", { folder: current.folder, script })}
          />
        ) : (
          <>
            <header>
              <div>
                <h1>Skills</h1>
                <p className="muted">{library ?? "Todavía no has elegido una biblioteca."}</p>
              </div>
              <div className="actions">
                {library && <button onClick={() => void load(library)}>Actualizar</button>}
                {library && (
                  <button
                    onClick={() => {
                      show("catalog");
                      setEditing("new");
                    }}
                  >
                    + Nueva skill
                  </button>
                )}
                <button className="primary" onClick={() => void chooseLibrary()}>
                  Elegir biblioteca
                </button>
              </div>
            </header>

            {error && <p className="error" role="alert">✕ {error}</p>}
            {loading && skills.length === 0 && <p className="muted">Leyendo…</p>}
            {!library && (
              <p className="muted">
                Elige una carpeta que contenga skills: cada una es una subcarpeta con un archivo SKILL.md.
              </p>
            )}
            {library && !loading && !error && skills.length === 0 && (
              <p className="muted">No hay skills en esta carpeta. Cada skill necesita su subcarpeta con SKILL.md.</p>
            )}

            {skills.length > 0 && (
              <>
                <div className="row filters">
                  <input type="search" value={text} aria-label="Buscar" placeholder="Buscar por nombre, descripción o etiqueta" onChange={(e) => setText(e.target.value)} />
                  <select value={state} aria-label="Estado" onChange={(e) => setState(e.target.value as Status | "")}>
                    <option value="">Todos los estados</option>
                    {(["ok", "warn", "error"] as const).map((s) => (
                      <option key={s} value={s}>{LABEL[s]}</option>
                    ))}
                  </select>
                  <span className="muted small" role="status">
                    {visible.length} de {skills.length}
                  </span>
                </div>
                {tags.length > 0 && (
                  <ul className="chips">
                    {tags.map((t) => (
                      <li key={t}>
                        <button className="chip" aria-pressed={t === activeTag} onClick={() => setTag(t === activeTag ? "" : t)}>
                          {t}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {visible.length === 0 && <p className="muted">Ninguna skill coincide. Cambia el texto o quita el filtro.</p>}
              </>
            )}

            <ul className="grid">
              {visible.map((skill) => (
                <li key={skill.path}>
                  <button
                    className="card"
                    onClick={() => setSelected(skill.folder)}
                    onMouseEnter={(e) => playCover(e.currentTarget, true)}
                    onMouseLeave={(e) => playCover(e.currentTarget, false)}
                    onFocus={(e) => playCover(e.currentTarget, true)}
                    onBlur={(e) => playCover(e.currentTarget, false)}
                  >
                    {skill.cover && <Cover cover={skill.cover} />}
                    <span className="card-name">
                      <strong>{skill.name}</strong>
                      {states.get(skill.folder) !== "ok" && (
                        <span className={`badge ${states.get(skill.folder)}`}>{LABEL[states.get(skill.folder) ?? "ok"]}</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </>
  );
}
