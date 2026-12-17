/** Dónde se guardan las skills y los agentes: biblioteca propia, usuario o proyecto. */
export type Level = "library" | "user" | "project";

export interface Levels {
  level: Level;
  projects: string[];
  project: string;
  /** Carpeta de la biblioteca, elegida por la persona (por ejemplo en otro disco). */
  library: string;
}

/** Sin nada guardado se empieza en la biblioteca, que aún no tiene carpeta. */
export const EMPTY: Levels = { level: "library", projects: [], project: "", library: "" };

export function parseLevels(text: string | null): Levels {
  try {
    const data = JSON.parse(text ?? "") as Partial<Levels>;
    const projects = Array.isArray(data.projects) ? data.projects.filter((p) => typeof p === "string" && p) : [];
    const project = projects.includes(data.project ?? "") ? data.project! : (projects[0] ?? "");
    // Lo guardado por la 0.2.0 y 0.2.1 no tiene biblioteca: se pasa a ella para que elija su carpeta.
    if (typeof data.library !== "string") return { ...EMPTY, projects, project };
    // El nivel «proyecto» ya no se elige aquí: los proyectos tienen su propia sección.
    const level: Level = data.level === "user" ? "user" : "library";
    return { level, projects, project, library: data.library };
  } catch {
    return EMPTY;
  }
}

export const addProject = (state: Levels, path: string): Levels => ({
  ...state,
  level: "project",
  projects: state.projects.includes(path) ? state.projects : [...state.projects, path],
  project: path,
});

export const setLibrary = (state: Levels, path: string): Levels => ({ ...state, level: "library", library: path });

/** Solo lo quita de la lista: no toca la carpeta. */
export function removeProject(state: Levels, path: string): Levels {
  const projects = state.projects.filter((p) => p !== path);
  return { ...state, projects, project: projects[0] ?? "" };
}

export const projectName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/** Carpeta base del nivel: la del proyecto o la de la biblioteca. Vacía en el nivel de usuario. */
export function basePath(state: Levels): string | undefined {
  if (state.level === "project") return state.project || undefined;
  if (state.level === "library") return state.library || undefined;
  return undefined;
}

/** Si ya se puede leer y guardar en el nivel elegido. */
export const isReady = (state: Levels): boolean => state.level === "user" || basePath(state) !== undefined;

export function levelName(state: Levels): string {
  const base = basePath(state);
  if (state.level === "user") return "Usuario";
  if (state.level === "library") return base ? `Para proyectos: ${projectName(base)}` : "Para proyectos";
  return base ? `Proyecto: ${projectName(base)}` : "Proyecto";
}

/** Nombre corto para la etiqueta de cada tarjeta. */
export const levelBadge = (level: Level): string => (level === "user" ? "Usuario" : level === "library" ? "Para proyectos" : "Proyecto");

export function levelNote(level: Level): string {
  if (level === "user") return " · activas siempre, en todos tus proyectos";
  if (level === "library") return " · Claude no las usa hasta que las metas en un proyecto desde «Proyectos»";
  return " · solo en este proyecto";
}

export const emptyHint = (level: Level): string =>
  level === "library" ? "Elige la carpeta donde guardarás las skills para tus proyectos, por ejemplo en el disco E." : "Añade la carpeta de un proyecto.";
