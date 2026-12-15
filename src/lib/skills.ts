import { parse } from "yaml";

export interface Cover {
  path: string;
  version: number;
  /** Guion de la animación, si la portada es una. */
  script?: string | null;
}

/** Lo que devuelve el backend por cada carpeta con SKILL.md. */
export interface RawSkill {
  folder: string;
  path: string;
  content: string;
  problem: string | null;
  files: string[];
  tags: string[];
  cover: Cover | null;
}

export interface Skill {
  folder: string;
  path: string;
  content: string;
  files: string[];
  tags: string[];
  cover: Cover | null;
  fields: Record<string, unknown>;
  name: string;
  description: string;
  /** Motivo por el que no se pudo leer la skill. */
  problem?: string;
}

/** El frontmatter solo cuenta si "---" es la primera línea del archivo. */
export function readFrontmatter(content: string): { data: Record<string, unknown>; problem?: string } {
  const text = content.replace(/^\uFEFF/, "");
  if (!/^---[ \t]*\r?\n/.test(text)) return { data: {} };
  const match = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(\r?\n|$)/m.exec(text);
  if (!match) return { data: {}, problem: "El frontmatter no se cierra con ---" };
  try {
    const data: unknown = parse(match[1]);
    if (data == null) return { data: {} };
    if (typeof data !== "object" || Array.isArray(data)) {
      return { data: {}, problem: "El frontmatter no es una lista de campos" };
    }
    return { data: data as Record<string, unknown> };
  } catch {
    return { data: {}, problem: "El YAML del frontmatter no se puede leer" };
  }
}

export function toSkill(raw: RawSkill): Skill {
  const { data, problem } = readFrontmatter(raw.content);
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return {
    ...raw,
    fields: data,
    name: text(data.name) || raw.folder,
    description: text(data.description),
    problem: raw.problem ?? problem,
  };
}

export interface Filter {
  text: string;
  tag: string;
  /** Carpetas que cumplen el estado elegido; sin definir, todas. */
  folders?: Set<string>;
}

/** Sin mayúsculas ni tildes, para que "codigo" encuentre "Código". */
const plain = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Cada palabra buscada debe estar en el nombre, la descripción o las etiquetas. */
export function filterSkills(skills: Skill[], { text, tag, folders }: Filter): Skill[] {
  const words = plain(text).split(/\s+/).filter(Boolean);
  return skills.filter((skill) => {
    if (tag && !skill.tags.includes(tag)) return false;
    if (folders && !folders.has(skill.folder)) return false;
    const haystack = plain([skill.name, skill.description, ...skill.tags].join(" "));
    return words.every((word) => haystack.includes(word));
  });
}

/** Lo que conviene revisar antes de usar una skill ajena. No es un análisis de seguridad. */
export function riskNotes(skill: Skill): string[] {
  const notes: string[] = [];
  if (skill.files.some((f) => f.startsWith("scripts/") || /\.(py|sh|js|mjs|ts|ps1|bat|cmd|exe)$/i.test(f))) {
    notes.push("Trae scripts o programas");
  }
  if (skill.fields["hooks"] != null) notes.push("Define hooks");
  if (skill.fields["allowed-tools"] != null) notes.push("Pide permisos de herramientas");
  if (/!`[^`]+`|^```!/m.test(skill.content)) notes.push("Ejecuta comandos al cargarse");
  return notes;
}

/** Skill encontrada en una carpeta o repositorio, antes de importarla. */
export interface Candidate {
  relative: string;
  content: string;
  problem: string | null;
  files: string[];
}

export interface Found extends Skill {
  relative: string;
  /** Ya hay una carpeta con ese nombre en la biblioteca. */
  exists: boolean;
}

/**
 * El nombre de carpeta será el de origen. Si la skill es el origen entero,
 * se usa su campo `name` o, si no sirve, el nombre del origen.
 */
export function toFound(candidate: Candidate, source: string, library: string[]): Found {
  const last = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
  let folder = last(candidate.relative);
  if (!folder) {
    const declared = readFrontmatter(candidate.content).data["name"];
    folder =
      typeof declared === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(declared)
        ? declared
        : last(source).replace(/\.git$/, "");
  }
  return {
    ...toSkill({ ...candidate, folder, path: candidate.relative, tags: [], cover: null }),
    relative: candidate.relative,
    // Windows no distingue mayúsculas en los nombres de carpeta.
    exists: library.some((name) => name.toLowerCase() === folder.toLowerCase()),
  };
}

/** Nombres de carpeta repetidos entre las skills marcadas: solo una puede usar cada uno. */
export function repeatedNames(found: Found[]): string[] {
  const names = found.map((f) => f.folder.toLowerCase());
  return [...new Set(names.filter((name, i) => names.indexOf(name) !== i))];
}
