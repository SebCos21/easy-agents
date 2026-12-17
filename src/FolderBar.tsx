import { useState, type ReactNode } from "react";
import { join, leaf, membersOf, moveTargets, parentOf, pretty, SEP } from "./lib/folders";

export interface Folders {
  names: string[];
  items: Record<string, string>;
}

export const NO_FOLDERS: Folders = { names: [], items: {} };

interface Props {
  kind?: "skills" | "agentes";
  folders: Folders;
  /** Carpeta que se está viendo; vacía para la raíz. */
  active: string;
  /** Skills que existen en el nivel. */
  skills: string[];
  chosen: string[];
  onActive: (name: string) => void;
  onAdd: (path: string) => Promise<boolean>;
  /** Renombra o mueve: recibe la ruta nueva completa. */
  onRename: (from: string, to: string) => Promise<boolean>;
  onDelete: (name: string) => void;
  onMove: (name: string | null) => void;
  onShare: (skills: string[], filename: string) => void;
  onClear: () => void;
  /** Panel de copiar o cortar: sobre la carpeta que se ve o sobre lo marcado. */
  transfer?: (close: () => void, scope: "folder" | "chosen") => ReactNode;
}

export default function FolderBar({ kind = "skills", folders, active, skills, chosen, onActive, onAdd, onRename, onDelete, onMove, onShare, onClear, transfer }: Props) {
  /** Nombre que se escribe: carpeta nueva o nuevo nombre. */
  const [naming, setNaming] = useState<{ rename: boolean; value: string } | null>(null);
  const [menu, setMenu] = useState(false);
  const [moving, setMoving] = useState(false);
  const [transferring, setTransferring] = useState<"folder" | "chosen" | null>(null);
  const members = (name: string) => membersOf(folders.items, name).filter((s) => skills.includes(s));
  const crumbs = active ? active.split(SEP).map((name, i, all) => ({ name, path: all.slice(0, i + 1).join(SEP) })) : [];
  const noun = kind === "agentes" ? "agentes" : "skills";

  async function confirm() {
    if (!naming) return;
    const done = naming.rename ? await onRename(active, join(parentOf(active), naming.value)) : await onAdd(join(active, naming.value));
    if (done) setNaming(null);
  }

  /** Cierra el menú y hace la acción. */
  const pick = (action: () => void) => () => {
    setMenu(false);
    setMoving(false);
    action();
  };

  return (
    <>
      <div className="folders">
        <span className="muted small">Carpetas:</span>
        <button className="chip" aria-pressed={!active} onClick={() => onActive("")}>
          Todas
        </button>
        {crumbs.map((c, i) => (
          <span key={c.path} className="folders">
            <span className="muted">/</span>
            <button className="chip" aria-pressed={i === crumbs.length - 1} onClick={() => onActive(c.path)}>
              {c.name}
            </button>
          </span>
        ))}
        {naming ? (
          <form
            className="folders"
            onSubmit={(event) => {
              event.preventDefault();
              void confirm();
            }}
          >
            <input
              autoFocus
              value={naming.value}
              maxLength={40}
              aria-label="Nombre de la carpeta"
              placeholder={naming.rename ? "Nuevo nombre" : active ? `Carpeta dentro de ${leaf(active)}` : "Nombre de la carpeta"}
              onChange={(e) => setNaming({ ...naming, value: e.target.value })}
            />
            <button className="primary" disabled={!naming.value.trim()}>Guardar</button>
            <button type="button" onClick={() => setNaming(null)}>Cancelar</button>
          </form>
        ) : (
          <>
            <button className="chip" onClick={() => setNaming({ rename: false, value: "" })}>
              {active ? "+ Carpeta aquí dentro" : "+ Carpeta"}
            </button>
            {active && (
              <span
                className="menu"
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget)) {
                    setMenu(false);
                    setMoving(false);
                  }
                }}
              >
                <button aria-haspopup="menu" aria-expanded={menu} aria-label={`Acciones de la carpeta ${leaf(active)}`} onClick={() => setMenu(!menu)}>
                  ⋯
                </button>
                {menu && (
                  <div className="menu-list" role="menu">
                    <button role="menuitem" onClick={pick(() => setNaming({ rename: true, value: leaf(active) }))}>Renombrar</button>
                    {moving ? (
                      <select
                        autoFocus
                        value=""
                        aria-label="Mover la carpeta a"
                        onChange={(e) => {
                          const to = e.target.value;
                          pick(() => void onRename(active, to === SEP ? leaf(active) : join(to, leaf(active))))();
                        }}
                      >
                        <option value="" disabled>Elige dónde…</option>
                        {parentOf(active) && <option value={SEP}>Raíz (sin carpeta)</option>}
                        {moveTargets(folders.names, active).map((name) => (
                          <option key={name} value={name}>{pretty(name)}</option>
                        ))}
                      </select>
                    ) : (
                      <button role="menuitem" onClick={() => setMoving(true)}>Mover carpeta a…</button>
                    )}
                    {transfer && <button role="menuitem" onClick={pick(() => setTransferring("folder"))}>Copiar o cortar…</button>}
                    <button role="menuitem" disabled={members(active).length === 0} onClick={pick(() => onShare(members(active), leaf(active)))}>
                      Compartir carpeta
                    </button>
                    <button role="menuitem" className="danger" onClick={pick(() => onDelete(active))}>Eliminar carpeta</button>
                  </div>
                )}
              </span>
            )}
          </>
        )}
      </div>
      {chosen.length > 0 && (
        <div className="folders selection" role="group" aria-label="Lo marcado">
          <strong>
            {chosen.length} {chosen.length === 1 ? (kind === "agentes" ? "marcado" : "marcada") : kind === "agentes" ? "marcados" : "marcadas"}
          </strong>
          <select value="" aria-label="Mover a carpeta" onChange={(e) => onMove(e.target.value === SEP ? null : e.target.value)}>
            <option value="" disabled>Mover a…</option>
            {folders.names.map((name) => (
              <option key={name} value={name}>{pretty(name)}</option>
            ))}
            <option value={SEP}>Sin carpeta</option>
          </select>
          {transfer && <button onClick={() => setTransferring("chosen")}>Copiar o cortar…</button>}
          <button onClick={() => onShare(chosen, chosen.length === 1 ? chosen[0] : `mis-${noun}`)}>Compartir</button>
          <button className="link" onClick={onClear}>Quitar selección</button>
        </div>
      )}
      {transfer && transferring && transfer(() => setTransferring(null), transferring)}
    </>
  );
}
