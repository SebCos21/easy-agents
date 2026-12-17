import { invoke } from "@tauri-apps/api/core";
import { ask, open } from "@tauri-apps/plugin-dialog";
import { useEffect, useMemo, useState } from "react";
import type { Folders } from "./FolderBar";
import LevelBar from "./LevelBar";
import { pretty } from "./lib/folders";
import { type Agent, toAgent } from "./lib/agents";
import { basePath, emptyHint, type Levels, levelName } from "./lib/levels";
import { type Candidate, type Found, repeatedNames, riskNotes, toFound } from "./lib/skills";

interface Props {
  levels: Levels;
  /** Guarda la lista de proyectos y la carpeta de la biblioteca cuando cambian aquí. */
  onSave: (next: Levels) => void;
  onImported: () => Promise<void>;
}

/** Dónde se guardará lo importado y qué hay ya allí. */
interface Destination {
  library: string;
  agentsDir: string;
  skills: string[];
  agents: string[];
  folders: string[];
}

interface Scan {
  source: string;
  root: string;
  skills: Candidate[];
  agents: { relative: string; content: string }[];
}

interface FoundAgent extends Agent {
  /** Nombre del archivo con el que se guardará. */
  filename: string;
  exists: boolean;
}

const RISKY = ["permissionMode", "hooks", "mcpServers"];
const NEW = "\u0000nueva";

function agentNotes(agent: Agent): string[] {
  const notes = RISKY.filter((key) => agent.fields[key] != null).map((key) => `Define ${key}`);
  if (agent.fields.tools == null) notes.push("Hereda todas las herramientas");
  else if (/Bash|PowerShell|Write|Edit/.test(String(agent.fields.tools))) notes.push("Puede editar o ejecutar");
  return notes;
}

const lower = (list: string[]) => list.map((s) => s.toLowerCase());
const sourceName = (source: string) =>
  source.replace(/[\\/]+$/, "").split(/[\\/]/).pop()?.replace(/\.(git|zip|md)$/i, "") ?? "";

/** Importa skills y agentes de un .zip, una carpeta, un repositorio o un .md. */
export default function Import({ levels, onSave, onImported }: Props) {
  // Por defecto lo subido va a la biblioteca, si ya tiene carpeta.
  const [target, setTarget] = useState<Levels>(levels.library ? { ...levels, level: "library" } : levels);
  const [destination, setDestination] = useState<Destination | null>(null);
  const [source, setSource] = useState("");
  const [scan, setScan] = useState<Scan | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [folder, setFolder] = useState("");
  const [newFolder, setNewFolder] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const base = basePath(target) ?? "";
  const targetName = target.level === "user" ? "Usuario (todos tus proyectos)" : base ? levelName(target) : "";

  async function readDestination(level: Levels["level"], base: string): Promise<Destination> {
    const arg = { project: level === "user" ? null : base };
    const [library, agentsDir] = await Promise.all([invoke<string>("level_dir", arg), invoke<string>("agents_dir", arg)]);
    const [skills, agents, skillFolders, agentFolders] = await Promise.all([
      invoke<{ folder: string }[]>("list_skills", { library }),
      invoke<{ file: string }[]>("list_agents", { dir: agentsDir }),
      invoke<Folders>("list_folders", { library }),
      invoke<Folders>("list_folders", { library: agentsDir }),
    ]);
    const folders = [...new Set([...skillFolders.names, ...agentFolders.names])].sort((a, b) => a.localeCompare(b, "es"));
    return { library, agentsDir, skills: skills.map((s) => s.folder), agents: agents.map((a) => a.file), folders };
  }

  useEffect(() => {
    let current = true;
    setDestination(null);
    if (target.level !== "user" && !base) return;
    readDestination(target.level, base).then(
      (next) => current && setDestination(next),
      (e) => current && setError(String(e)),
    );
    return () => void (current = false);
  }, [target.level, base]);

  // Se recalcula al cambiar de destino: lo que «ya existe» depende de él.
  const found = useMemo<Found[]>(
    () => (scan ? scan.skills.map((c) => toFound(c, scan.source, destination?.skills ?? [])) : []),
    [scan, destination],
  );
  const agents = useMemo<FoundAgent[]>(() => {
    const taken = lower(destination?.agents ?? []);
    return (scan?.agents ?? []).map((c) => {
      const filename = c.relative.replace(/^.*\//, "");
      const agent = toAgent({ file: c.relative, path: c.relative, content: c.content, problem: null });
      return { ...agent, filename, exists: taken.includes(filename.toLowerCase()) };
    });
  }, [scan, destination]);

  const repeated = repeatedNames(found);
  const agentNames = lower(agents.map((a) => a.filename));
  const single = agents.length === 1 && found.length === 0;

  /** Por qué no se marca sola; vacío si se marca. */
  function skillReason(skill: Found): string {
    if (skill.exists) return "Ya hay una con ese nombre en el destino: se reemplazaría.";
    if (repeated.includes(skill.folder.toLowerCase())) return "Hay otra con el mismo nombre en lo encontrado: marca solo una.";
    return "";
  }
  function agentReason(agent: FoundAgent): string {
    const name = agent.filename.toLowerCase();
    if (agent.exists) return "Ya hay uno con ese nombre en el destino: se reemplazaría.";
    if (agentNames.indexOf(name) !== agentNames.lastIndexOf(name)) return "Hay otro con el mismo nombre de archivo: marca solo uno.";
    if (!single && !/(^|\/)agents?\//i.test(agent.file)) return "No está en una carpeta «agents»: puede ser un .md que no es un agente.";
    return "";
  }

  // Al llegar un resultado nuevo se marca lo que no tiene motivo para quedar fuera.
  useEffect(() => {
    if (!scan || !destination) return;
    setChosen(
      new Set([
        ...found.filter((f) => !skillReason(f)).map((f) => `s:${f.relative}`),
        ...agents.filter((a) => !agentReason(a)).map((a) => `a:${a.file}`),
      ]),
    );
    // Solo al llegar otro origen, no al cambiar de destino.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scan, destination === null]);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setError("");
    setDone("");
    try {
      await action();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  function search(from: string) {
    if (!from.trim() || !destination) return;
    void run("Buscando…", async () => {
      setScan(null);
      const result = await invoke<{ root: string; found: Candidate[]; agents: { relative: string; content: string }[] }>("scan_source", {
        library: destination.library,
        source: from.trim(),
      });
      setScan({ source: from.trim(), root: result.root, skills: result.found, agents: result.agents });
      // Varias cosas juntas van por defecto a una carpeta con el nombre del origen.
      if (result.found.length + result.agents.length > 1) {
        setFolder(NEW);
        setNewFolder(sourceName(from.trim()).slice(0, 40));
      } else {
        setFolder("");
      }
    });
  }

  async function choose(directory: boolean) {
    const path = directory
      ? await open({ directory: true, title: "Carpeta o repositorio" })
      : await open({ title: "Paquete o agente", filters: [{ name: "Zip o agente", extensions: ["zip", "md"] }] });
    if (!path) return;
    setSource(path);
    search(path);
  }

  function importChosen() {
    if (!scan || !destination) return;
    const skills = found.filter((f) => chosen.has(`s:${f.relative}`));
    const picked = agents.filter((a) => chosen.has(`a:${a.file}`));
    const into = folder === NEW ? newFolder.trim() : folder;
    void run("Importando…", async () => {
      if (folder === NEW && !into) throw "Escribe el nombre de la carpeta o elige «Sin carpeta».";
      const twice = repeatedNames(skills);
      if (twice.length > 0) throw `Marca solo una skill con el nombre: ${twice.join(", ")}`;
      const names = lower(picked.map((a) => a.filename));
      if (new Set(names).size !== names.length) throw "Marca solo un agente por nombre de archivo";
      const replaced = [...skills.filter((f) => f.exists).map((f) => f.folder), ...picked.filter((a) => a.exists).map((a) => a.filename)];
      if (replaced.length > 0) {
        const replace = await ask(`Se reemplazarán: ${replaced.join(", ")}. Lo actual se enviará a la papelera.`, { title: "Reemplazar", kind: "warning" });
        if (!replace) return;
      }
      const { library, agentsDir } = destination;
      if (skills.length > 0) {
        const items = skills.map((f) => ({ relative: f.relative, name: f.folder }));
        await invoke("import_skills", { library, root: scan.root, items, overwrite: skills.some((f) => f.exists) });
      }
      if (picked.length > 0) {
        const items = picked.map((a) => ({ relative: a.file, name: a.filename }));
        await invoke("import_agents", { dir: agentsDir, root: scan.root, items, overwrite: picked.some((a) => a.exists) });
      }
      if (into) {
        for (const [dir, list] of [
          [library, skills.map((f) => f.folder)],
          [agentsDir, picked.map((a) => a.filename)],
        ] as const) {
          if (list.length === 0) continue;
          const existing = await invoke<Folders>("list_folders", { library: dir });
          const name = existing.names.find((n) => n.toLowerCase() === into.toLowerCase()) ?? into;
          if (name === into && !existing.names.includes(into)) await invoke("add_folder", { library: dir, name });
          await invoke("move_to_folder", { library: dir, skills: list, name });
        }
      }
      setDestination(await readDestination(target.level, base));
      await onImported();
      setScan(null);
      const list = [...skills.map((f) => f.folder), ...picked.map((a) => a.name)].join(", ");
      setDone(`Importado en ${levelName(target)}${into ? `, carpeta «${into}»` : ""}: ${list}`);
    });
  }

  /** Marca o desmarca todo un grupo: «s:» skills, «a:» agentes. */
  function mark(prefix: string, on: boolean) {
    const rest = [...chosen].filter((k) => !k.startsWith(prefix));
    setChosen(new Set(on ? [...rest, ...keys.filter((k) => k.startsWith(prefix))] : rest));
  }

  function toggle(key: string) {
    const next = new Set(chosen);
    if (!next.delete(key)) next.add(key);
    setChosen(next);
  }

  const keys = [...found.map((f) => `s:${f.relative}`), ...agents.map((a) => `a:${a.file}`)];
  const total = keys.length;

  return (
    <>
      <h1>Subir</h1>
      <p className="muted">Skills y agentes desde un .zip que te compartieron, una carpeta, un repositorio o un .md. Nada de lo descargado se ejecuta.</p>

      <section className="panel">
        <h2>Destino</h2>
        <p className="muted small">
          <strong>Biblioteca</strong>: tu catálogo, en la carpeta que elegiste (por ejemplo en el disco E). <strong>Usuario</strong>: sirven en todos tus proyectos, pero se guardan en el disco del sistema. <strong>Proyecto</strong>: solo en el proyecto que elijas.
        </p>
        <LevelBar
          state={target}
          onChange={(next) => {
            setTarget(next);
            if (next.projects.join("\n") !== levels.projects.join("\n") || next.library !== levels.library) onSave(next);
          }}
        />
        {target.level !== "user" && !base && <p className="muted">{emptyHint(target.level)}</p>}
      </section>

      <form
        className="panel"
        onSubmit={(event) => {
          event.preventDefault();
          search(source);
        }}
      >
        <label htmlFor="source">.zip, .md, carpeta, repositorio local o dirección de GitHub</label>
        <div className="row">
          <input id="source" value={source} placeholder="https://github.com/usuario/repositorio" onChange={(e) => setSource(e.target.value)} />
          <button type="button" disabled={!!busy || !destination} onClick={() => void choose(true)}>
            Elegir carpeta
          </button>
          <button type="button" disabled={!!busy || !destination} onClick={() => void choose(false)}>
            Elegir archivo
          </button>
          <button className="primary" disabled={!!busy || !source.trim() || !destination}>
            Buscar
          </button>
        </div>
      </form>

      {busy && <p className="muted" role="status">{busy}</p>}
      {error && <p className="error" role="alert">✕ {error}</p>}
      {done && <p className="notice" role="status">✓ {done}</p>}
      {scan && total === 0 && <p className="muted">No hay skills ni agentes en ese origen.</p>}

      {scan && total > 0 && (
        <section className="panel">
          <h2>Encontrado: {total}</h2>
          <p className="muted small">
            Las marcas ⚠ son avisos para que revises antes de usarlas; no impiden importarlas. Lo que no se marca solo dice por qué debajo.
          </p>
          <div className="row">
            <button type="button" onClick={() => setChosen(new Set(keys))}>Marcar todo</button>
            <button type="button" onClick={() => setChosen(new Set())}>Ninguno</button>
          </div>
          <div className="two">
            <div>
              <h3>Skills ({found.length})</h3>
              {found.length > 0 && (
                <div className="row">
                  <button type="button" onClick={() => mark("s:", true)}>Marcar todas</button>
                  <button type="button" onClick={() => mark("s:", false)}>Ninguna</button>
                </div>
              )}
              {found.length === 0 && <p className="muted small">No se encontró ninguna skill (carpeta con un SKILL.md).</p>}
              {found.map((skill) => {
                const key = `s:${skill.relative}`;
                const reason = skillReason(skill);
                return (
                  <label className="check" key={key}>
                    <input type="checkbox" checked={chosen.has(key)} onChange={() => toggle(key)} />
                    <span>
                      <strong>{skill.folder}</strong>{" "}
                      {riskNotes(skill).map((note) => (
                        <span key={note} className="warning">⚠ {note}</span>
                      ))}
                      {skill.problem && <span className="warning">⚠ {skill.problem}</span>}
                      <br />
                      <span className="muted small">{skill.description || "Sin descripción."}</span>
                      <br />
                      <span className="muted small">{skill.relative || "(carpeta elegida)"}</span>
                      {reason && (
                        <>
                          <br />
                          <span className="small reason">{reason}</span>
                        </>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
            <div>
              <h3>Agentes ({agents.length})</h3>
              {agents.length > 0 && (
                <div className="row">
                  <button type="button" onClick={() => mark("a:", true)}>Marcar todos</button>
                  <button type="button" onClick={() => mark("a:", false)}>Ninguno</button>
                </div>
              )}
              {agents.length === 0 && (
                <p className="muted small">No se encontró ningún agente. Se buscan archivos .md con «name» y «description», por ejemplo en .claude/agents.</p>
              )}
              {agents.map((agent) => {
                const key = `a:${agent.file}`;
                const reason = agentReason(agent);
                return (
                  <label className="check" key={key}>
                    <input type="checkbox" checked={chosen.has(key)} onChange={() => toggle(key)} />
                    <span>
                      <strong>{agent.name}</strong>{" "}
                      {agentNotes(agent).map((note) => (
                        <span key={note} className="warning">⚠ {note}</span>
                      ))}
                      {agent.problem && <span className="warning">⚠ {agent.problem}</span>}
                      <br />
                      <span className="muted small">{agent.description || "Sin descripción."}</span>
                      <br />
                      <span className="muted small">{agent.file}</span>
                      {reason && (
                        <>
                          <br />
                          <span className="small reason">{reason}</span>
                        </>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="row into">
            <label htmlFor="into">Guardar en la carpeta</label>
            <select id="into" value={folder} onChange={(e) => setFolder(e.target.value)}>
              <option value="">Sin carpeta</option>
              {destination?.folders.map((name) => (
                <option key={name} value={name}>{pretty(name)}</option>
              ))}
              <option value={NEW}>Nueva carpeta…</option>
            </select>
            {folder === NEW && (
              <input value={newFolder} maxLength={120} aria-label="Nombre de la carpeta nueva" placeholder="Nombre, o Diseño/ASCII para una carpeta dentro de otra" onChange={(e) => setNewFolder(e.target.value)} />
            )}
          </div>
          <p className="muted small">Se guardarán en {targetName || "el proyecto que elijas"}.</p>
          <div className="row">
            <button className="primary" disabled={!!busy || chosen.size === 0 || !destination} onClick={importChosen}>
              Importar marcados ({chosen.size})
            </button>
          </div>
        </section>
      )}
    </>
  );
}
