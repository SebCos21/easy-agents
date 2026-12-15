/** Nivel elegido y proyectos añadidos. */
export interface Levels {
  level: "user" | "project";
  projects: string[];
  project: string;
}

export const EMPTY: Levels = { level: "user", projects: [], project: "" };

export function parseLevels(text: string | null): Levels {
  try {
    const data = JSON.parse(text ?? "") as Partial<Levels>;
    const projects = Array.isArray(data.projects) ? data.projects.filter((p) => typeof p === "string" && p) : [];
    const project = projects.includes(data.project ?? "") ? data.project! : (projects[0] ?? "");
    return { level: data.level === "project" ? "project" : "user", projects, project };
  } catch {
    return EMPTY;
  }
}

export const addProject = (state: Levels, path: string): Levels => ({
  level: "project",
  projects: state.projects.includes(path) ? state.projects : [...state.projects, path],
  project: path,
});

/** Solo lo quita de la lista: no toca la carpeta. */
export function removeProject(state: Levels, path: string): Levels {
  const projects = state.projects.filter((p) => p !== path);
  return { ...state, projects, project: projects[0] ?? "" };
}

export const projectName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
