import { invoke } from "@tauri-apps/api/core";
import { ask, open } from "@tauri-apps/plugin-dialog";
import { useEffect, useMemo, useState } from "react";
import type { Folders } from "./FolderBar";
import { join, leaf, membersOf, pretty, under } from "./lib/folders";
import { basePath, projectName, type Levels } from "./lib/levels";

interface Props {
  kind: "skills" | "agents";
  /** Carpeta de skills o de agentes del nivel que se está viendo. */
  sourceDir: string;
  folders: Folders;
  /** Skills o agentes que existen en este nivel. */
  names: string[];
  /** Carpeta que se está viendo; vacía en la raíz. */
  active: string;
  chosen: string[];
  levels: Levels;
  onDone: (message: string, removedFolder: string) => void;
  onError: (message: string) => void;
  onClose: () => void;
  /** Guarda la carpeta de «Para proyectos» cuando aún no tiene. */
  onLibrary?: (path: string) => void;
}

interface Destination {
  key: string;
  label: string;
  /** Ruta del proyecto o de la biblioteca; `null` es el nivel de usuario. */
  project: string | null;
}

const same = (a: string | null, b: string | null) => (a ?? "").replace(/\\/g, "/").toLowerCase() === (b ?? "").replace(/\\/g, "/").toLowerCase();

/** Copiar o cortar la carpeta que se ve (o lo marcado) a otra carpeta, a la biblioteca, al usuario o a un proyecto. */
export default function TransferPanel({ kind, sourceDir, folders, names, active, chosen, levels, onDone, onError, onClose, onLibrary }: Props) {
  const [cut, setCut] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const here = basePath(levels) ?? null;
  const destinations = useMemo(() => {
    const list: Destination[] = [];
    if (levels.library) list.push({ key: `lib:${levels.library}`, label: "Para proyectos", project: levels.library });
    list.push({ key: "user", label: "Usuario (~/.claude)", project: null });
    for (const path of [...levels.projects, ...picked]) {
      if (!list.some((d) => same(d.project, path))) list.push({ key: `proj:${path}`, label: `Proyecto: ${projectName(path)}`, project: path });
    }
    return list.map((d) => ({ ...d, here: levels.level === "user" ? d.project === null : d.project !== null && same(d.project, here) }));
  }, [levels, picked, here]);
  const [key, setKey] = useState(() => (destinations.find((d) => !d.here) ?? destinations[0]).key);
  const destination = destinations.find((d) => d.key === key) ?? destinations[0];

  const [targetDir, setTargetDir] = useState("");
  const [target, setTarget] = useState<Folders>({ names: [], items: {} });
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    setFolder("");
    void (async () => {
      try {
        const dir = destination.here
          ? sourceDir
          : await invoke<string>(kind === "skills" ? "level_dir" : "agents_dir", { project: destination.project });
        const list = await invoke<Folders>("list_folders", { library: dir });
        if (current) {
          setTargetDir(dir);
          setTarget(list);
        }
      } catch (e) {
        if (current) onError(String(e));
      }
    })();
    return () => {
      current = false;
    };
  }, [destination.key, destination.here, destination.project, sourceDir, kind]);

  const noun = kind === "skills" ? "skills" : "agentes";
  const what = active ? `la carpeta «${leaf(active)}»` : `${chosen.length} ${noun} marcad${kind === "skills" ? "as" : "os"}`;
  // Dentro de sí misma no se puede meter una carpeta.
  const options = target.names.filter((n) => !(destination.here && active && under(n, active)));

  async function pickFolder() {
    const path = await open({ directory: true, title: "Elige el proyecto o la carpeta de destino" });
    if (typeof path !== "string") return;
    setPicked((list) => (list.includes(path) ? list : [...list, path]));
    setKey(`proj:${path}`);
  }

  async function chooseLibrary() {
    const path = await open({ directory: true, title: "Carpeta de tus skills para proyectos (por ejemplo en el disco E)", defaultPath: "E:\\" });
    if (typeof path !== "string" || !onLibrary) return;
    onLibrary(path);
    setKey(`lib:${path}`);
  }

  async function run(overwrite: boolean): Promise<void> {
    setBusy(true);
    try {
      const base = active ? join(folder, leaf(active)) : folder;
      if (destination.here && active && cut && base === active) throw new Error("La carpeta ya está ahí");
      const entries = active
        ? membersOf(folders.items, active)
            .filter((m) => names.includes(m))
            .map((name) => ({ name, folder: base + folders.items[name].slice(active.length) }))
        : chosen.map((name) => ({ name, folder: folder || null }));
      const newFolders = active ? folders.names.filter((n) => under(n, active)).map((n) => base + n.slice(active.length)) : [];
      const result = await invoke<string[]>("transfer_items", { kind, source: sourceDir, target: targetDir, entries, newFolders, cut, overwrite });
      // Al cortar una carpeta, la de origen queda vacía y se quita.
      let removed = "";
      if (cut && active) {
        const now = await invoke<Folders>("list_folders", { library: sourceDir });
        if (membersOf(now.items, active).length === 0) {
          await invoke("rename_folder", { library: sourceDir, from: active, to: null });
          removed = active;
        }
      }
      const verb = cut ? (destination.here ? "Movid" : "Cortad") : "Copiad";
      const ending = kind === "skills" ? "as" : "os";
      const renamed = destination.here && !cut ? " Las copias se llaman «nombre-copia»; su nombre interno no cambia: edítalo si lo necesitas." : "";
      onDone(`${verb}${ending} ${result.length} ${noun} a ${destination.here ? "otra carpeta de aquí" : destination.label}.${renamed}`, removed);
      onClose();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (message.startsWith("Ya existen en el destino") && !overwrite) {
        const sure = await ask(`${message}. ¿Reemplazarlos? Los actuales irán a la papelera.`, { title: "Reemplazar", kind: "warning" });
        if (sure) return run(true);
      } else {
        onError(message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    if (cut && !destination.here) {
      const sure = await ask(`Se copiará a «${destination.label}» y se quitará de aquí (irá a la papelera).`, { title: "Cortar", kind: "warning" });
      if (!sure) return;
    }
    await run(false);
  }

  const ready = !!targetDir && (active || chosen.length > 0);
  return (
    <div className="transfer" role="group" aria-label="Copiar o cortar">
      <div className="row">
        <strong>{active ? `Carpeta «${pretty(active)}»` : `${chosen.length} ${noun} marcad${kind === "skills" ? "as" : "os"}`}</strong>
        <div className="segmented" role="group" aria-label="Acción">
          <button aria-pressed={!cut} onClick={() => setCut(false)}>Copiar</button>
          <button aria-pressed={cut} onClick={() => setCut(true)}>Cortar</button>
        </div>
        <span className="muted small">{cut ? "Se quita del origen." : "Se queda también en el origen."}</span>
      </div>
      <div className="row">
        <label>
          A dónde va{" "}
          <select value={destination.key} aria-label="Destino" onChange={(e) => setKey(e.target.value)}>
            {destinations.map((d) => (
              <option key={d.key} value={d.key}>
                {d.here ? `Aquí (${d.label}), otra carpeta` : d.label}
              </option>
            ))}
          </select>
        </label>
        {!levels.library && onLibrary && <button className="primary" onClick={() => void chooseLibrary()}>Elegir carpeta de «Para proyectos»…</button>}
        <button onClick={() => void pickFolder()}>Otro proyecto…</button>
        <label>
          En la carpeta{" "}
          <select value={folder} aria-label="Carpeta de destino" onChange={(e) => setFolder(e.target.value)}>
            <option value="">Sin carpeta (raíz)</option>
            {options.map((n) => (
              <option key={n} value={n}>{pretty(n)}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="row">
        <button className="primary" disabled={!ready || busy} onClick={() => void start()}>
          {busy ? "Trabajando…" : `${cut ? "Cortar" : "Copiar"} ${what}`}
        </button>
        <button onClick={onClose}>Cancelar</button>
        {!destination.here && <span className="muted small">En el destino va a {destination.project ?? "~/.claude"}\.claude\{kind}</span>}
      </div>
    </div>
  );
}
