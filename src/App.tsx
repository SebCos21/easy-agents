import { invoke } from "@tauri-apps/api/core";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Agents from "./Agents";
import AgentValidator from "./AgentValidator";
import logoDark from "../assets/logo-oscuro.svg";
import logoLight from "../assets/logo-claro.svg";
import Cover, { playCover } from "./Cover";
import Detail from "./Detail";
import Editor from "./Editor";
import FolderBar, { type Folders, NO_FOLDERS } from "./FolderBar";
import FolderCards from "./FolderCards";
import TransferPanel from "./TransferPanel";
import ProjectPush from "./ProjectPush";
import { childrenOf, countIn, parentOf, under } from "./lib/folders";
import Import from "./Import";
import LevelBar from "./LevelBar";
import { basePath, emptyHint, type Levels, levelBadge, levelName as nameOf, levelNote, parseLevels } from "./lib/levels";
import TitleBar from "./TitleBar";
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
  const [visit, setVisit] = useState(0);
  const [validating, setValidating] = useState<"skill" | "agent">("skill");
  const [skills, setSkills] = useState<Skill[]>([]);
  const [groups, setGroups] = useState<Folders>(NO_FOLDERS);
  const [folder, setFolder] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState("");
  const [tag, setTag] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [section, setSection] = useState<"catalog" | "agents" | "import" | "projects" | "validator">("catalog");
  const [state, setState] = useState<Status | "">("");
  /** "new" crea; "edit" edita la skill seleccionada. */
  const [editing, setEditing] = useState<"new" | "edit" | null>(null);
  const dirty = useRef(false);
  const setDirty = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);

  const userLevel = levels.level === "user";
  /** Carpeta del proyecto o de la biblioteca; sin ella, el nivel de usuario. */
  const project = basePath(levels);
  const levelName = nameOf(levels);

  const load = useCallback(async (path: string) => {
    latest.current = path;
    setLoading(true);
    setError("");
    try {
      const raw = await invoke<RawSkill[]>("list_skills", { library: path });
      // Si ya se cambió de nivel, esta lectura no vale.
      if (latest.current !== path) return;
      setSkills(raw.map(toSkill).sort((a, b) => a.name.localeCompare(b.name, "es")));
      const next = await invoke<Folders>("list_folders", { library: path });
      if (latest.current === path) setGroups(next);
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
    setGroups(NO_FOLDERS);
    setFolder("");
    setPicked([]);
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
    // Solo en un proyecto una skill de usuario con el mismo nombre le gana.
    if (levels.level !== "project") setPersonal([]);
    else invoke<string[]>("personal_skills").then(setPersonal, () => setPersonal([]));
  }, [levels.level, library]);

  const tags = [...new Set(skills.flatMap((s) => s.tags))].sort((a, b) => a.localeCompare(b, "es"));
  const activeTag = tags.includes(tag) ? tag : "";
  // Estado rápido de cada skill: reglas locales sin leer scripts.
  const states = useMemo(
    () => new Map(skills.map((s) => [s.folder, status(validate({ ...s, problem: s.content ? undefined : s.problem }, { personal }))])),
    [skills, personal],
  );
  const activeFolder = groups.names.includes(folder) ? folder : "";
  const allowed =
    state || activeFolder
      ? new Set(
          skills
            .filter((s) => (!state || states.get(s.folder) === state) && (!activeFolder || under(groups.items[s.folder] ?? "", activeFolder)))
            .map((s) => s.folder),
        )
      : undefined;
  // Sin filtros se navega por carpetas: cada una muestra sus subcarpetas y lo que tiene directamente.
  const browsing = !text.trim() && !state && !activeTag;
  const matching = filterSkills(skills, { text, tag: activeTag, folders: allowed });
  const visible = browsing ? matching.filter((s) => (groups.items[s.folder] ?? "") === activeFolder) : matching;
  const chosen = picked.filter((p) => skills.some((s) => s.folder === p));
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

  /** Cambia las carpetas; devuelve si salió bien. */
  async function organize(command: string, args: Record<string, unknown>) {
    if (!library) return false;
    setActionError("");
    setNotice("");
    try {
      await invoke(command, { library, ...args });
      setGroups(await invoke<Folders>("list_folders", { library }));
      return true;
    } catch (e) {
      setActionError(String(e));
      return false;
    }
  }

  function share(list: string[], filename: string) {
    void act(async () => {
      const destination = await save({
        title: "Compartir skills",
        defaultPath: `${filename.replace(/[<>:"/\\|?*]/g, "-")}.zip`,
        filters: [{ name: "Archivo zip", extensions: ["zip"] }],
      });
      if (!destination) return;
      await invoke("share_skills", { library, skills: list, destination });
      return `Paquete con ${list.length} ${list.length === 1 ? "skill" : "skills"} guardado en ${destination}. Quien lo reciba lo abre con «Subir».`;
    });
  }

  function deleteFolder(name: string) {
    void act(async () => {
      const sure = await ask(`Se quitará la carpeta «${name}». Sus skills y carpetas no se borran: pasan a la carpeta de arriba.`, { title: "Eliminar carpeta", kind: "warning" });
      if (sure && (await organize("rename_folder", { from: name, to: null }))) setFolder(parentOf(name));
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

  async function go(view: "catalog" | "agents" | "import" | "projects" | "validator") {
    if (!(await canLeave())) return;
    // El validador abre en lo que estabas viendo.
    if (view === "validator" && section !== "validator") setValidating(section === "agents" ? "agent" : "skill");
    show(view);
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

  function show(view: "catalog" | "agents" | "import" | "projects" | "validator") {
    setEditing(null);
    setVisit((n) => n + 1);
    setSection(view);
    // El validador abre la skill que estabas viendo.
    if (view !== "validator") setSelected(null);
    setActionError("");
    setNotice("");
  }

  /** Guarda la carpeta de «Para proyectos» sin cambiar de pantalla. */
  function quietLibrary(path: string) {
    const next = { ...levels, library: path };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setLevels(next);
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
      <nav data-tauri-drag-region>
        <picture>
          <source srcSet={logoDark} media="(prefers-color-scheme: dark)" />
          <img src={logoLight} alt="easy-agents" data-tauri-drag-region />
        </picture>
        <button aria-current={section === "catalog"} onClick={() => void go("catalog")}>
          Skills
        </button>
        <button aria-current={section === "agents"} onClick={() => void go("agents")}>
          Agentes
        </button>
        <button aria-current={section === "import"} onClick={() => void go("import")}>
          Subir
        </button>
        <button aria-current={section === "projects"} onClick={() => void go("projects")}>
          Proyectos
        </button>
        <button aria-current={section === "validator"} disabled={!library} onClick={() => void go("validator")}>
          Validador
        </button>
      </nav>
      <div className="content">
      <TitleBar />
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
            onSaved={async (saved) => {
              // Una skill nueva entra en la carpeta que se estaba viendo.
              if (editing === "new" && activeFolder) await organize("move_to_folder", { skills: [saved], name: activeFolder });
              await load(library);
              setSelected(saved);
              setEditing(null);
              setNotice("Guardada");
            }}
          />
        ) : section === "agents" ? (
          <Agents key={visit} levels={levels} onLevels={(next) => void changeLevels(next)} onLibrary={quietLibrary} onDirty={setDirty} canLeave={canLeave} />
        ) : section === "validator" && library ? (
          <>
          <LevelBar state={levels} onChange={(next) => void changeLevels(next)} />
          <div className="row levels">
            <span className="segmented" role="group" aria-label="Qué validar">
              <button aria-pressed={validating === "skill"} onClick={() => setValidating("skill")}>Skills</button>
              <button aria-pressed={validating === "agent"} onClick={() => setValidating("agent")}>Agentes</button>
            </span>
          </div>
          {validating === "skill" ? (
            <Validator key={library} userLevel={levels.level !== "project"} library={library} skills={skills} initial={selected ?? ""} onChanged={() => load(library)} />
          ) : (
            <>
              <h1>Validador</h1>
              <p className="muted">«Validar» usa reglas locales y «claude plugin validate», sin gastar cupo. La IA solo actúa con sus botones.</p>
              <AgentValidator key={library} level={levels.level} project={levels.level === "user" ? levels.project || undefined : project} />
            </>
          )}
          </>
        ) : section === "projects" ? (
          <ProjectPush levels={levels} onLevels={(next) => { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); setLevels(next); }} />
        ) : section === "import" ? (
          <>
            <Import
              levels={levels}
              onSave={(saved) => {
                const next = { ...levels, projects: saved.projects, library: saved.library, project: saved.projects.includes(levels.project) ? levels.project : (saved.projects[0] ?? "") };
                localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
                setLevels(next);
              }}
              onImported={async () => {
                if (library) await load(library);
              }}
            />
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
                  {library ?? emptyHint(levels.level)}
                  {library && levelNote(levels.level)}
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

            {library && !error && (
              <FolderBar
                key={library}
                folders={groups}
                active={activeFolder}
                skills={skills.map((s) => s.folder)}
                chosen={chosen}
                onActive={setFolder}
                onAdd={(name) => organize("add_folder", { name })}
                onRename={async (from, to) => {
                  const done = await organize("rename_folder", { from, to });
                  if (done && (activeFolder === from || activeFolder.startsWith(`${from}/`))) setFolder(to + activeFolder.slice(from.length));
                  return done;
                }}
                onDelete={deleteFolder}
                onMove={(name) => void organize("move_to_folder", { skills: chosen, name })}
                onShare={share}
                onClear={() => setPicked([])}
                transfer={(close, scope) => (
                  <TransferPanel
                    kind="skills"
                    sourceDir={library}
                    folders={groups}
                    names={skills.map((s) => s.folder)}
                    active={scope === "folder" ? activeFolder : ""}
                    chosen={chosen}
                    levels={levels}
                    onDone={(message, removed) => {
                      setActionError("");
                      setNotice(message);
                      if (removed) setFolder(parentOf(removed));
                      setPicked([]);
                      void load(library);
                    }}
                    onError={setActionError}
                    onClose={close}
                    onLibrary={quietLibrary}
                  />
                )}
              />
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
                    {browsing ? `${visible.length} aquí · ${skills.length} en total` : `${visible.length} de ${skills.length}`}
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
                {!browsing && visible.length === 0 && <p className="muted">Ninguna skill coincide. Cambia el texto o quita el filtro.</p>}
              </>
            )}

            <ul className="grid">
              {browsing && (
                <FolderCards
                  names={childrenOf(groups.names, activeFolder)}
                  count={(name) => countIn(groups.items, name)}
                  subfolders={(name) => childrenOf(groups.names, name).length}
                  noun={["skill", "skills"]}
                  onOpen={setFolder}
                />
              )}
              {visible.map((skill) => (
                <li key={skill.path}>
                  <input
                    type="checkbox"
                    className="pick"
                    aria-label={`Seleccionar ${skill.name}`}
                    checked={chosen.includes(skill.folder)}
                    onChange={(e) => setPicked(e.target.checked ? [...chosen, skill.folder] : chosen.filter((c) => c !== skill.folder))}
                  />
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
                      <span className="badge level">{levelBadge(levels.level)}</span>
                      {groups.items[skill.folder] && <span className="badge level">{groups.items[skill.folder]}</span>}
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
      </div>
    </>
  );
}
