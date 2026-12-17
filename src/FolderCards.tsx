import { leaf } from "./lib/folders";

interface Props {
  /** Rutas completas de las carpetas que se muestran. */
  names: string[];
  /** Skills o agentes que tiene la carpeta, contando las carpetas de dentro. */
  count: (name: string) => number;
  /** Carpetas que tiene directamente dentro. */
  subfolders: (name: string) => number;
  noun: [string, string];
  onOpen: (name: string) => void;
}

/** Carpetas como tarjetas del catálogo: lo que está dentro solo se ve al abrirlas. */
export default function FolderCards({ names, count, subfolders, noun, onOpen }: Props) {
  return (
    <>
      {names.map((name) => {
        const n = count(name);
        const subs = subfolders(name);
        return (
          <li key={`carpeta:${name}`}>
            <button className="card folder" aria-label={`Abrir la carpeta ${leaf(name)}`} onClick={() => onOpen(name)}>
              <svg viewBox="0 0 48 40" aria-hidden="true">
                <path d="M2 6a4 4 0 0 1 4-4h12l5 5h19a4 4 0 0 1 4 4v23a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" />
              </svg>
              <span className="card-name">
                <strong>{leaf(name)}</strong>
                <span className="muted small">
                  {n} {n === 1 ? noun[0] : noun[1]}
                  {subs > 0 && ` · ${subs} ${subs === 1 ? "carpeta" : "carpetas"}`}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </>
  );
}
