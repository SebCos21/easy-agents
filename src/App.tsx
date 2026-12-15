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
import LevelBar from "./LevelBar";
import { type Levels, parseLevels, projectName } from "./lib/levels";
import Validator, { LABEL } from "./Validator";
import { filterSkills, type RawSkill, type Skill, toSkill } from "./lib/skills";
import { type Status, status, validate } from "./lib/validate";

const STORAGE_KEY = "niveles";
/** Carpeta que usaba la versión 0.1.0. */
const OLD_LIBRARY = "biblioteca";

export default function App() {
  const [levels, setLevels] = useState(() => parseLevels(localStorage.getItem(STORAGE_KEY)));
  /** Carpeta de skills del nivel elegido; null si falta elegir proyecto. */
  const [library, setLibrary] = useState<string | null>(null);
  const [personal, setPersonal] = useState<string[]>([]);
  const latest = useRef("");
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

  const userLevel = levels.level === "user";
  const project = userLevel ? undefined : levels.project || undefined;
  const levelName = userLevel ? "Usuario" : project ? `Proyecto: ${projectName(project)}` : "Proyecto";

  const load = useCallback(async (path: string) => {
    latest.current = path;
    setLoading(true);
    setError("");
    try {
      const raw = await invoke<RawSkill[]>("list_skills", { library: path });
      // Si ya se cambió de nivel, esta lectura no vale.
      if (latest.current !== path) return;
      setSkills(raw.map(toSkill).sort((a, b) => a.name.localeCompare(b.name, "es")));
    } catch (e) {
      setSkills([]);
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let current = true;
    setLibrary(null);
    setSkills([]);
    setError("");
    if (userLevel || project) {
      invoke<string>("level_dir", { project: project ?? null }).then(
        (path) => current && setLibrary(path),
        (e) => current && setError(String(e)),
      );
    }
    return () => void (current = false);
  }, [userLevel, project]);

  useEffect(() => {
    if (library) void load(library);
  }, [library, load]);

  // En un proyecto, una skill de usuario con el mismo nombre le gana.
  useEffect(() => {
    if (userLevel) setPersonal([]);
    else invoke<string[]>("personal_skills").then(setPersonal, () => setPersonal([]));
  }, [userLevel, library]);

  const tags = [...new Set(skills.flatMap((s) => s.tags))].sort((a, b) => a.localeCompare(b, "es"));
  const activeTag = tags.includes(tag) ? tag : "";
  // Estado rápido de cada skill: reglas locales sin leer scripts.
  const states = useMemo(
    () => new Map(skills.map((s) => [s.folder, status(validate({ ...s, problem: s.content ? undefined : s.problem }, { personal }))])),
    [skills, personal],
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
      const sure = await ask(`«${folder}» (${levelName}) se enviará a la papelera y Claude dejará de verla. ¿Eliminarla?`, {
        title: "Eliminar skill",
        kind: "warning",
      });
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

  async function changeLevels(next: Levels) {
    if (!(await canLeave())) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    show(section === "validator" ? "catalog" : section);
    setSelected(null);
    setText("");
    setState("");
    setLevels(next);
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
            project={project}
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
          <>
          <LevelBar state={levels} onChange={(next) => void changeLevels(next)} />
          <Validator key={library} userLevel={userLevel} library={library} skills={skills} initial={selected ?? ""} onChanged={() => load(library)} />
          </>
        ) : section === "import" && library ? (
          <>
            <LevelBar state={levels} onChange={(next) => void changeLevels(next)} />
            <Import key={library} library={library} level={levelName} existing={skills.map((s) => s.folder)} onImported={() => load(library)} />
          </>
        ) : current ? (
          <Detail
            key={current.folder}
            skill={current}
            level={levelName}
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
                <p className="muted">
                  {library ?? "Añade la carpeta de un proyecto."}
                  {library && (userLevel ? " · valen en todos tus proyectos" : " · solo en este proyecto")}
                </p>
              </div>
              <div className="actions">
                {library && <button onClick={() => void load(library)}>Actualizar</button>}
                {library && (
                  <button
                    className="primary"
                    onClick={() => {
                      show("catalog");
                      setEditing("new");
                    }}
                  >
                    + Nueva skill
                  </button>
                )}
              </div>
            </header>
            <LevelBar state={levels} onChange={(next) => void changeLevels(next)} />

            {error && <p className="error" role="alert">✕ {error}</p>}
            {loading && skills.length === 0 && <p className="muted">Leyendo…</p>}
            {library && !loading && !error && skills.length === 0 && (
              <p className="muted">
                Todavía no hay skills en este nivel. Crea una o tráelas con «Subir».
                {localStorage.getItem(OLD_LIBRARY) && ` Tu biblioteca anterior sigue en ${localStorage.getItem(OLD_LIBRARY)}.`}
              </p>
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
                        <span className="badge level">{userLevel ? "Usuario" : "Proyecto"}</span>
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
