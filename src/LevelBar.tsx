import { open } from "@tauri-apps/plugin-dialog";
import { addProject, type Levels, projectName, removeProject, setLibrary } from "./lib/levels";

interface Props {
  state: Levels;
  onChange: (next: Levels) => void;
}

/** Selector de nivel: usuario o proyecto. */
export default function LevelBar({ state, onChange }: Props) {
  async function add() {
    const path = await open({ directory: true, title: "Carpeta del proyecto" });
    if (path) onChange(addProject(state, path));
  }

  async function chooseLibrary() {
    const path = await open({ directory: true, title: "Carpeta de tu biblioteca (por ejemplo en el disco E)", defaultPath: state.library || "E:\\" });
    if (path) onChange(setLibrary(state, path));
  }

  return (
    <div className="row levels">
      <span className="segmented" role="group" aria-label="Nivel">
        <button aria-pressed={state.level === "library"} title="Tu catálogo, en la carpeta que elijas" onClick={() => onChange({ ...state, level: "library" })}>
          Biblioteca
        </button>
        <button aria-pressed={state.level === "user"} onClick={() => onChange({ ...state, level: "user" })}>
          Usuario
        </button>
        <button aria-pressed={state.level === "project"} onClick={() => onChange({ ...state, level: "project" })}>
          Proyecto
        </button>
      </span>
      {state.level === "library" && (
        <>
          {state.library && <span className="muted small path" title={state.library}>{state.library}</span>}
          <button onClick={() => void chooseLibrary()}>{state.library ? "Cambiar carpeta" : "Elegir carpeta de la biblioteca"}</button>
        </>
      )}
      {state.level === "project" && (
        <>
          {state.projects.length > 0 && (
            <select value={state.project} aria-label="Proyecto" onChange={(e) => onChange({ ...state, project: e.target.value })}>
              {state.projects.map((p) => (
                <option key={p} value={p}>{projectName(p)}</option>
              ))}
            </select>
          )}
          <button onClick={() => void add()}>Añadir proyecto</button>
          {state.project && (
            <button title="No borra nada del disco" onClick={() => onChange(removeProject(state, state.project))}>
              Quitar de la lista
            </button>
          )}
        </>
      )}
    </div>
  );
}
