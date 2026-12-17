import { open } from "@tauri-apps/plugin-dialog";
import { type Levels, setLibrary } from "./lib/levels";

interface Props {
  state: Levels;
  onChange: (next: Levels) => void;
}

/** Selector de nivel: usuario (siempre activas) o para proyectos (tu biblioteca). */
export default function LevelBar({ state, onChange }: Props) {
  async function chooseLibrary() {
    const path = await open({ directory: true, title: "Carpeta de tus skills para proyectos (por ejemplo en el disco E)", defaultPath: state.library || "E:\\" });
    if (path) onChange(setLibrary(state, path));
  }

  return (
    <div className="row levels">
      <span className="segmented" role="group" aria-label="Nivel">
        <button aria-pressed={state.level === "user"} title="Siempre en uso, en todos tus proyectos" onClick={() => onChange({ ...state, level: "user" })}>
          Usuario
        </button>
        <button aria-pressed={state.level === "library"} title="Solo para cuando entras a un proyecto; se guardan en la carpeta que elijas" onClick={() => onChange({ ...state, level: "library" })}>
          Para proyectos
        </button>
      </span>
      {state.level === "library" && (
        <>
          {state.library && <span className="muted small path" title={state.library}>{state.library}</span>}
          <button className={state.library ? undefined : "primary"} onClick={() => void chooseLibrary()}>{state.library ? "Cambiar carpeta" : "Elegir carpeta de tus skills para proyectos"}</button>
        </>
      )}
    </div>
  );
}
