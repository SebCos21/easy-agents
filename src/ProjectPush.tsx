import { invoke } from "@tauri-apps/api/core";
import { ask, open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type Folders, NO_FOLDERS } from "./FolderBar";
import { type RawAgent, toAgent } from "./lib/agents";
import { leaf, pretty, under } from "./lib/folders";
import { addProject, type Levels, projectName, removeProject, setLibrary } from "./lib/levels";
import type { RawSkill } from "./lib/skills";

interface Props {
  levels: Levels;
  onLevels: (next: Levels) => void;
}

interface Item {
  key: string;
  label: string;
  /** Carpeta de la app donde está en la biblioteca. */
  folder: string;
}

interface Dirs {
  skills: string;
  agents: string;
}

const base = (file: string) => file.split(/[\\/]/).pop() ?? file;

/** Lista con carpetas: marcar una carpeta marca todo lo que tiene dentro. */
function Column({ title, items, groups, marked, exists, onChange }: {
  title: string;
  items: Item[];
  groups: Folders;
  marked: Set<string>;
  exists: (key: string) => boolean;
  onChange: (next: Set<string>) => void;
}) {
  const toggle = (keys: string[], on: boolean) => {
    const next = new Set(marked);
    for (const key of keys) (on ? next.add(key) : next.delete(key));
    onChange(next);
  };
  const sections = ["", ...groups.names].map((path) => ({
    path,
    direct: items.filter((i) => i.folder === path),
    all: items.filter((i) => (path ? under(i.folder, path) : true)),
  })).filter((s) => s.all.length > 0 && (s.path || s.direct.length > 0));
  const depth = (path: string) => (path ? path.split("/").length - 1 : 0);

  return (
    <div>
      <h3>{title} <span className="muted small">({marked.size} de {items.length})</span></h3>
      {items.length === 0 && <p className="muted small">No hay en tu biblioteca.</p>}
      {items.length > 0 && (
        <p className="row">
          <button className="link" onClick={() => onChange(new Set(items.map((i) => i.key)))}>Marcar todas</button>
          <button className="link" onClick={() => onChange(new Set())}>Ninguna</button>
        </p>
      )}
      {sections.map((s) => {
        const keys = s.all.map((i) => i.key);
        const every = keys.every((k) => marked.has(k));
        return (
          <div key={s.path || "raiz"} className="tree" style={{ paddingLeft: depth(s.path) * 18 }}>
            {s.path && (
              <label className="check tree-head">
                <input type="checkbox" checked={every} aria-label={`Marcar la carpeta ${pretty(s.path)}`} onChange={() => toggle(keys, !every)} />
                <strong>{leaf(s.path)}</strong>
                <span className="muted small">{keys.filter((k) => marked.has(k)).length} de {keys.length}</span>
              </label>
            )}
            {s.direct.map((i) => (
              <label key={i.key} className="check" style={{ paddingLeft: s.path ? 18 : 0 }}>
                <input type="checkbox" checked={marked.has(i.key)} aria-label={`Meter ${i.label}`} onChange={() => toggle([i.key], !marked.has(i.key))} />
                <span>{i.label}</span>
                {exists(i.key) && <span className="reason">ya está en el proyecto: se reemplaza</span>}
              </label>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** Elige un proyecto y mete en él, con un clic, las skills y agentes que marques de tu biblioteca. */
export default function ProjectPush({ levels, onLevels }: Props) {
  const [lib, setLib] = useState<{ dirs: Dirs; skills: Item[]; agents: Item[]; sg: Folders; ag: Folders } | null>(null);
  const [inside, setInside] = useState<{ dirs: Dirs; skills: Set<string>; agents: Set<string> } | null>(null);
  const [skills, setSkills] = useState<Set<string>>(new Set());
  const [agents, setAgents] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const project = levels.project;

  const dirsOf = (path: string) =>
    Promise.all([invoke<string>("level_dir", { project: path }), invoke<string>("agents_dir", { project: path })]).then(([s, a]) => ({ skills: s, agents: a }));

  const readLibrary = useCallback(async () => {
    if (!levels.library) return setLib(null);
    try {
      const dirs = await dirsOf(levels.library);
      const [rawSkills, rawAgents, sg, ag] = await Promise.all([
        invoke<RawSkill[]>("list_skills", { library: dirs.skills }).catch(() => [] as RawSkill[]),
        invoke<RawAgent[]>("list_agents", { dir: dirs.agents }).catch(() => [] as RawAgent[]),
        invoke<Folders>("list_folders", { library: dirs.skills }).catch(() => NO_FOLDERS),
        invoke<Folders>("list_folders", { library: dirs.agents }).catch(() => NO_FOLDERS),
      ]);
      setLib({
        dirs,
        sg,
        ag,
        skills: rawSkills.map((s) => ({ key: s.folder, label: s.folder, folder: sg.items[s.folder] ?? "" })).sort((a, b) => a.label.localeCompare(b.label, "es")),
        agents: rawAgents.map((a) => ({ key: a.file, label: toAgent(a).name || a.file, folder: ag.items[a.file] ?? "" })).sort((a, b) => a.label.localeCompare(b.label, "es")),
      });
    } catch (e) {
      setError(String(e));
    }
  }, [levels.library]);

  const readProject = useCallback(async () => {
    if (!project) return setInside(null);
    try {
      const dirs = await dirsOf(project);
      const [rawSkills, rawAgents] = await Promise.all([
        invoke<RawSkill[]>("list_skills", { library: dirs.skills }).catch(() => [] as RawSkill[]),
        invoke<RawAgent[]>("list_agents", { dir: dirs.agents }).catch(() => [] as RawAgent[]),
      ]);
      setInside({ dirs, skills: new Set(rawSkills.map((s) => s.folder)), agents: new Set(rawAgents.map((a) => base(a.file))) });
    } catch (e) {
      setError(String(e));
    }
  }, [project]);

  useEffect(() => void readLibrary(), [readLibrary]);
  useEffect(() => {
    setSkills(new Set());
    setAgents(new Set());
    void readProject();
  }, [readProject]);

  async function addRepo() {
    const path = await open({ directory: true, title: "Carpeta del proyecto" });
    if (path) onLevels({ ...addProject(levels, path), level: levels.level });
  }

  async function chooseLibrary() {
    const path = await open({ directory: true, title: "Carpeta de tus skills para proyectos (por ejemplo en el disco E)", defaultPath: levels.library || "E:\\" });
    if (path) onLevels({ ...setLibrary(levels, path), level: levels.level });
  }

  const total = skills.size + agents.size;
  const clashes = useMemo(
    () => [...skills].filter((s) => inside?.skills.has(s)).concat([...agents].map(base).filter((a) => inside?.agents.has(a))),
    [skills, agents, inside],
  );

  async function push() {
    if (!lib || !inside) return;
    setError("");
    setNotice("");
    if (clashes.length > 0) {
      const sure = await ask(`Ya están en el proyecto: ${clashes.join(", ")}. ¿Reemplazarlas? Las actuales irán a la papelera.`, { title: "Reemplazar", kind: "warning" });
      if (!sure) return;
    }
    setBusy(true);
    try {
      const overwrite = clashes.length > 0;
      const send = (kind: "skills" | "agents", chosen: Set<string>, groups: Folders, from: string, to: string) =>
        chosen.size === 0
          ? Promise.resolve([])
          : invoke<string[]>("transfer_items", {
              kind,
              source: from,
              target: to,
              entries: [...chosen].map((name) => ({ name, folder: groups.items[name] ?? null })),
              newFolders: [],
              cut: false,
              overwrite,
            });
      const done = await send("skills", skills, lib.sg, lib.dirs.skills, inside.dirs.skills);
      const doneAgents = await send("agents", agents, lib.ag, lib.dirs.agents, inside.dirs.agents);
      setNotice(`Metidas en «${projectName(project)}»: ${done.length} skills y ${doneAgents.length} agentes. Claude las verá al abrir ese proyecto.`);
      setSkills(new Set());
      setAgents(new Set());
      await readProject();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Proyectos</h1>
      <p className="muted">Elige el proyecto, marca qué skills y agentes de tu biblioteca van allí y pulsa el botón: se copian solos a la carpeta <code>.claude</code> del proyecto.</p>
      {error && <p className="error" role="alert">✕ {error}</p>}
      {notice && <p className="notice" role="status">✓ {notice}</p>}

      <div className="row levels">
        {levels.projects.length > 0 && (
          <select value={project} aria-label="Proyecto" onChange={(e) => onLevels({ ...levels, project: e.target.value })}>
            {levels.projects.map((p) => (
              <option key={p} value={p}>{projectName(p)}</option>
            ))}
          </select>
        )}
        <button className={levels.projects.length === 0 ? "primary" : undefined} onClick={() => void addRepo()}>
          {levels.projects.length === 0 ? "Elegir la carpeta del proyecto" : "Añadir otro proyecto"}
        </button>
        {project && (
          <button className="link" title="No borra nada del disco" onClick={() => onLevels(removeProject(levels, project))}>Quitar de la lista</button>
        )}
      </div>
      {project && <p className="muted small path" title={project}>{project}{inside && ` · ya tiene ${inside.skills.size} skills y ${inside.agents.size} agentes`}</p>}

      {!levels.library ? (
        <p>
          Aún no tienes carpeta de biblioteca. <button onClick={() => void chooseLibrary()}>Elegir carpeta de la biblioteca</button>
        </p>
      ) : !project ? (
        <p className="muted">Elige primero el proyecto.</p>
      ) : lib && (
        <>
          <div className="two">
            <Column title="Skills" items={lib.skills} groups={lib.sg} marked={skills} exists={(k) => !!inside?.skills.has(k)} onChange={setSkills} />
            <Column title="Agentes" items={lib.agents} groups={lib.ag} marked={agents} exists={(k) => !!inside?.agents.has(base(k))} onChange={setAgents} />
          </div>
          <div className="row">
            <button className="primary" disabled={total === 0 || busy || !inside} onClick={() => void push()}>
              {busy ? "Metiendo…" : total === 0 ? "Marca algo para meterlo" : `Meter ${total} en ${projectName(project)}`}
            </button>
            <span className="muted small">Lo de la biblioteca no se toca.</span>
          </div>
        </>
      )}
    </>
  );
}
