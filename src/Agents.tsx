import { invoke } from "@tauri-apps/api/core";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import AgentEditor from "./AgentEditor";
import FolderBar, { type Folders, NO_FOLDERS } from "./FolderBar";
import FolderCards from "./FolderCards";
import TransferPanel from "./TransferPanel";
import { childrenOf, countIn, parentOf, under } from "./lib/folders";
import LevelBar from "./LevelBar";
import { type Agent, COLORS, type RawAgent, takenColors, toAgent } from "./lib/agents";
import { basePath, emptyHint, type Levels, levelBadge, levelName as nameOf, levelNote } from "./lib/levels";

interface Props {
  levels: Levels;
  onLevels: (next: Levels) => void;
  /** Guarda la carpeta de «Para proyectos» sin cambiar de pantalla. */
  onLibrary: (path: string) => void;
  onDirty: (dirty: boolean) => void;
  /** Pregunta si se pueden perder los cambios sin guardar. */
  canLeave: () => Promise<boolean>;
}

/** Catálogo, detalle y editor de agentes del nivel elegido. */
export default function Agents({ levels, onLevels, onLibrary, onDirty, canLeave }: Props) {
  const userLevel = levels.level === "user";
  const project = basePath(levels);
  const levelName = nameOf(levels);

  const [dir, setDir] = useState<string | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [groups, setGroups] = useState<Folders>(NO_FOLDERS);
  const [folder, setFolder] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<"new" | "edit" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const latest = useRef("");

  const load = useCallback(async (path: string) => {
    latest.current = path;
    try {
      const raw = await invoke<RawAgent[]>("list_agents", { dir: path });
      const next = await invoke<Folders>("list_folders", { library: path });
      if (latest.current !== path) return;
      setAgents(raw.map(toAgent).sort((a, b) => a.name.localeCompare(b.name, "es")));
      setGroups(next);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    let current = true;
    setDir(null);
    setAgents([]);
    setGroups(NO_FOLDERS);
    setFolder("");
    setPicked([]);
    setSelected(null);
    setEditing(null);
    setError("");
    setNotice("");
    if (userLevel || project) {
      invoke<string>("agents_dir", { project: project ?? null }).then(
        (path) => current && setDir(path),
        (e) => current && setError(String(e)),
      );
    }
    return () => void (current = false);
  }, [userLevel, project]);

  useEffect(() => {
    if (dir) void load(dir);
  }, [dir, load]);

  const activeFolder = groups.names.includes(folder) ? folder : "";
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  // Sin búsqueda se navega por carpetas: cada una muestra sus subcarpetas y lo que tiene directamente.
  const browsing = words.length === 0;
  const visible = agents.filter(
    (a) =>
      (browsing ? (groups.items[a.file] ?? "") === activeFolder : !activeFolder || under(groups.items[a.file] ?? "", activeFolder)) &&
      words.every((w) => `${a.name} ${a.description}`.toLowerCase().includes(w)),
  );
  const chosen = picked.filter((p) => agents.some((a) => a.file === p));
  const current = agents.find((a) => a.file === selected);

  async function act(action: () => Promise<string | void>) {
    setError("");
    setNotice("");
    try {
      setNotice((await action()) || "");
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    }
  }

  const organize = (command: string, args: Record<string, unknown>) =>
    act(async () => {
      await invoke(command, { library: dir, ...args });
      setGroups(await invoke<Folders>("list_folders", { library: dir }));
    });

  function share(files: string[], filename: string) {
    void act(async () => {
      const destination = await save({
        title: "Compartir agentes",
        defaultPath: `${filename.replace(/^.*\//, "").replace(/\.md$/i, "").replace(/[<>:"\\|?*]/g, "-")}.zip`,
        filters: [{ name: "Archivo zip", extensions: ["zip"] }],
      });
      if (!destination) return;
      await invoke("share_agents", { dir, files, destination });
      return `Paquete con ${files.length} ${files.length === 1 ? "agente" : "agentes"} guardado en ${destination}. Quien lo reciba lo abre con «Subir».`;
    });
  }

  function deleteFolder(name: string) {
    void act(async () => {
      const sure = await ask(`Se quitará la carpeta «${name}». Sus agentes y carpetas no se borran: pasan a la carpeta de arriba.`, { title: "Eliminar carpeta", kind: "warning" });
      if (sure && (await organize("rename_folder", { from: name, to: null }))) setFolder(parentOf(name));
    });
  }

  function remove(agent: Agent) {
    void act(async () => {
      const sure = await ask(`«${agent.name}» (${levelName}) se enviará a la papelera y Claude dejará de verlo. ¿Eliminarlo?`, {
        title: "Eliminar agente",
        kind: "warning",
      });
      if (!sure) return;
      await invoke("delete_agent", { dir, file: agent.file });
      setSelected(null);
      if (dir) await load(dir);
      return `«${agent.name}» está en la papelera`;
    });
  }

  function copyToRepo(agent: Agent) {
    void act(async () => {
      const repo = await open({ directory: true, title: "Repositorio de destino" });
      if (!repo) return;
      const exists = await invoke<boolean>("repo_has_agent", { repo, file: agent.file });
      if (exists) {
        const replace = await ask("El repositorio ya tiene un agente con ese archivo. El actual se enviará a la papelera. ¿Reemplazarlo?", {
          title: "Reemplazar agente",
          kind: "warning",
        });
        if (!replace) return;
      }
      const target = await invoke<string>("copy_agent", { dir, file: agent.file, repo, overwrite: exists });
      return `Copiado en ${target}`;
    });
  }

  function exportFile(agent: Agent) {
    void act(async () => {
      const destination = await save({
        title: "Exportar agente",
        defaultPath: agent.file.replace(/^.*\//, ""),
        filters: [{ name: "Markdown", extensions: ["md"] }],
      });
      if (!destination) return;
      await invoke("export_agent", { dir, file: agent.file, destination });
      return `Exportado en ${destination}`;
    });
  }

  const messages = (
    <>
      {error && <p className="error" role="alert">✕ {error}</p>}
      {notice && <p className="notice" role="status">✓ {notice}</p>}
    </>
  );

  if (dir && (editing === "new" || (editing === "edit" && current))) {
    const inFolder = editing === "new" ? activeFolder : (groups.items[current!.file] ?? "");
    return (
      <>
        {messages}
        <AgentEditor
          key={editing === "new" ? "nuevo" : current!.file}
          dir={dir}
          agent={editing === "edit" ? current : undefined}
          folder={inFolder}
          taken={takenColors(agents, groups.items, inFolder, editing === "edit" ? current!.file : undefined)}
          onDirty={onDirty}
          onCancel={() => void canLeave().then((leave) => leave && setEditing(null))}
          onSaved={async (file) => {
            // Un agente nuevo entra en la carpeta que se estaba viendo; uno renombrado conserva la suya.
            if (inFolder && file !== current?.file) await organize("move_to_folder", { skills: [file], name: inFolder });
            await load(dir);
            setSelected(file);
            setEditing(null);
            setNotice("Guardado");
          }}
        />
      </>
    );
  }

  if (current) {
    const fields = Object.entries(current.fields).filter(([key]) => key !== "name" && key !== "description");
    return (
      <article>
        {messages}
        <button autoFocus onClick={() => setSelected(null)}>← Agentes</button>
        <h1 className="title">
          {COLORS[current.color] && <span className="dot" style={{ background: COLORS[current.color] }} />}
          {current.name} <span className="badge level">{levelName}</span>
        </h1>
        <p className="muted">{current.description || "Sin descripción."}</p>
        <p className="muted small">{current.path}</p>
        {current.problem && <p className="error">✕ {current.problem}. Claude Code no cargará este agente.</p>}
        <div className="row">
          <button className="primary" onClick={() => copyToRepo(current)}>Copiar a un repositorio</button>
          <button onClick={() => exportFile(current)}>Exportar .md</button>
          <button onClick={() => setEditing("edit")}>Editar</button>
          <button className="danger" onClick={() => remove(current)}>Eliminar</button>
        </div>
        <div className="columns">
          <section className="panel">
            <h2>{current.file}</h2>
            <pre>{current.content}</pre>
          </section>
          <section className="panel">
            <h2>Configuración</h2>
            <dl>
              {fields.map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{typeof value === "string" ? value : JSON.stringify(value)}</dd>
                </div>
              ))}
              {current.fields.tools == null && (
                <div>
                  <dt>tools</dt>
                  <dd>Hereda todas</dd>
                </div>
              )}
            </dl>
          </section>
        </div>
      </article>
    );
  }

  return (
    <>
      {messages}
      <header>
        <div>
          <h1>Agentes</h1>
          <p className="muted">
            {dir ?? emptyHint(levels.level)}
            {dir && levelNote(levels.level)}
          </p>
        </div>
        <div className="actions">
          {dir && <button onClick={() => void load(dir)}>Actualizar</button>}
          {dir && <button className="primary" onClick={() => setEditing("new")}>+ Nuevo agente</button>}
        </div>
      </header>
      <LevelBar state={levels} onChange={onLevels} />

      {dir && (
        <FolderBar
          key={dir}
          kind="agentes"
          folders={groups}
          active={activeFolder}
          skills={agents.map((a) => a.file)}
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
              kind="agents"
              sourceDir={dir}
              folders={groups}
              names={agents.map((a) => a.file)}
              active={scope === "folder" ? activeFolder : ""}
              chosen={chosen}
              levels={levels}
              onDone={(message, removed) => {
                setError("");
                setNotice(message);
                if (removed) setFolder(parentOf(removed));
                setPicked([]);
                void load(dir);
              }}
              onError={setError}
              onClose={close}
              onLibrary={onLibrary}
            />
          )}
        />
      )}

      {agents.length > 0 && (
        <div className="row filters">
          <input type="search" value={text} aria-label="Buscar" placeholder="Buscar por nombre o descripción" onChange={(e) => setText(e.target.value)} />
          <span className="muted small" role="status">{browsing ? `${visible.length} aquí · ${agents.length} en total` : `${visible.length} de ${agents.length}`}</span>
        </div>
      )}
      {dir && agents.length === 0 && !error && <p className="muted">Todavía no hay agentes en este nivel. Crea uno o tráelos con «Subir».</p>}

      <ul className="grid">
        {browsing && (
          <FolderCards
            names={childrenOf(groups.names, activeFolder)}
            count={(name) => countIn(groups.items, name)}
            subfolders={(name) => childrenOf(groups.names, name).length}
            noun={["agente", "agentes"]}
            onOpen={setFolder}
          />
        )}
        {visible.map((agent) => (
          <li key={agent.file}>
            <input
              type="checkbox"
              className="pick"
              aria-label={`Seleccionar ${agent.name}`}
              checked={chosen.includes(agent.file)}
              onChange={(e) => setPicked(e.target.checked ? [...chosen, agent.file] : chosen.filter((c) => c !== agent.file))}
            />
            <button className="card agent" style={{ borderTopColor: COLORS[agent.color] }} onClick={() => setSelected(agent.file)}>
              <span className="card-name">
                <strong>{agent.name}</strong>
                <span className="muted small clamp">{agent.description}</span>
                <span className="badge level">{levelBadge(levels.level)}</span>
                {agent.model && <span className="badge level">{agent.model}</span>}
                {groups.items[agent.file] && <span className="badge level">{groups.items[agent.file]}</span>}
                {agent.problem && <span className="badge error">✕ Con errores</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
