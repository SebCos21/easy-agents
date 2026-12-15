import { useState } from "react";

export interface Folders {
  names: string[];
  items: Record<string, string>;
}

export const NO_FOLDERS: Folders = { names: [], items: {} };

interface Props {
  kind?: "skills" | "agentes";
  folders: Folders;
  /** Carpeta que se está viendo; vacía para todas. */
  active: string;
  /** Skills que existen en el nivel. */
  skills: string[];
  chosen: string[];
  onActive: (name: string) => void;
  onAdd: (name: string) => Promise<boolean>;
  onRename: (from: string, to: string) => Promise<boolean>;
  onDelete: (name: string) => void;
  onMove: (name: string | null) => void;
  onShare: (skills: string[], filename: string) => void;
  onClear: () => void;
}

export default function FolderBar({ kind = "skills", folders, active, skills, chosen, onActive, onAdd, onRename, onDelete, onMove, onShare, onClear }: Props) {
  /** Nombre que se escribe: carpeta nueva o nuevo nombre. */
  const [naming, setNaming] = useState<{ rename: boolean; value: string } | null>(null);
  const members = (name: string) => skills.filter((s) => folders.items[s] === name);

  async function confirm() {
    if (!naming) return;
    const done = naming.rename ? await onRename(active, naming.value) : await onAdd(naming.value);
    if (done) setNaming(null);
  }

  return (
    <>
      <div className="folders">
        <span className="muted small">Carpetas:</span>
        <button className="chip" aria-pressed={!active} onClick={() => onActive("")}>
          Todas
        </button>
        {folders.names.map((name) => (
          <button key={name} className="chip" aria-pressed={name === active} onClick={() => onActive(name === active ? "" : name)}>
            {name} ({members(name).length})
          </button>
        ))}
        {naming ? (
          <form
            className="folders"
            onSubmit={(event) => {
              event.preventDefault();
              void confirm();
            }}
          >
            <input autoFocus value={naming.value} maxLength={40} aria-label="Nombre de la carpeta" placeholder="Nombre de la carpeta" onChange={(e) => setNaming({ ...naming, value: e.target.value })} />
            <button className="primary" disabled={!naming.value.trim()}>Guardar</button>
            <button type="button" onClick={() => setNaming(null)}>Cancelar</button>
          </form>
        ) : (
          <>
            <button className="chip" onClick={() => setNaming({ rename: false, value: "" })}>+ Carpeta</button>
            {active && <button className="link" onClick={() => setNaming({ rename: true, value: active })}>Renombrar</button>}
            {active && <button className="link" onClick={() => onDelete(active)}>Eliminar carpeta</button>}
          </>
        )}
      </div>
      {skills.length > 0 && (
        <div className="folders">
          {active && (
            <button disabled={members(active).length === 0} onClick={() => onShare(members(active), active)}>
              Compartir carpeta
            </button>
          )}
          <button disabled={chosen.length === 0} onClick={() => onShare(chosen, chosen.length === 1 ? chosen[0] : `mis-${kind}`)}>
            Compartir {kind === "agentes" ? "seleccionados" : "seleccionadas"} ({chosen.length})
          </button>
          {chosen.length > 0 && (
            <>
              <select value="" aria-label="Mover a carpeta" onChange={(e) => onMove(e.target.value === "/" ? null : e.target.value)}>
                <option value="" disabled>Mover a…</option>
                {folders.names.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
                <option value="/">Sin carpeta</option>
              </select>
              <button className="link" onClick={onClear}>Quitar selección</button>
            </>
          )}
          {chosen.length === 0 && <span className="muted small">{kind === "agentes" ? "Marca agentes para compartirlos o moverlos." : "Marca skills para compartirlas o moverlas."}</span>}
        </div>
      )}
    </>
  );
}
