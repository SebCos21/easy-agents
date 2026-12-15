import { FIELDS, LIMITS } from "./form";
import { readFrontmatter } from "./skills";

export interface Finding {
  level: "error" | "warn";
  text: string;
  fix: string;
}

export interface Target {
  folder: string;
  content: string;
  files: string[];
  problem?: string | null;
  /** Texto de los scripts; sin él no se revisan dependencias. */
  scripts?: Record<string, string>;
}

export interface Context {
  /** Carpetas de las skills personales del equipo (~/.claude/skills). */
  personal?: string[];
  /** Otras skills de la biblioteca, para detectar descripciones parecidas. */
  others?: { folder: string; description: string }[];
}

export type Status = "ok" | "warn" | "error";

export const status = (findings: Finding[]): Status =>
  findings.some((f) => f.level === "error") ? "error" : findings.length > 0 ? "warn" : "ok";

const known = FIELDS.map((f) => f.key);
const plainKey = (key: string) => key.toLowerCase().replace(/[-_]/g, "");

/** Distancia de edición, para sugerir el campo bien escrito. */
export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

const words = (text: string) =>
  new Set(text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().match(/[a-z0-9]{4,}/g) ?? []);

function similar(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)];
  if (x.size < 4 || y.size < 4) return false;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / (x.size + y.size - shared) >= 0.6;
}

/** Archivos que SKILL.md menciona y no están en la carpeta. */
function missingLinks(body: string, files: string[]) {
  const clean = (path: string) => path.replace(/^\$\{CLAUDE_SKILL_DIR\}\//, "").replace(/^\.\//, "").split("#")[0];
  const exists = (path: string) => files.includes(path) || files.some((f) => f.startsWith(`${path.replace(/\/$/, "")}/`));
  const prose = body.replace(/^```[\s\S]*?^```/gm, "");
  const links = [...prose.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => clean(m[1]))
    .filter((p) => p && !/^([a-z]+:|\/|~|\.\.)/i.test(p) && !p.includes("\\"));
  const mentions = [...prose.matchAll(/`(?:\$\{CLAUDE_SKILL_DIR\}\/)?((?:scripts|references|assets)\/[\w./-]+\.\w+)`/g)].map(
    (m) => m[1],
  );
  return {
    links: [...new Set(links.filter((p) => !exists(p)))],
    mentions: [...new Set(mentions.filter((p) => !exists(p) && !links.includes(p)))],
  };
}

const PYTHON_STANDARD = new Set(
  (
    "__future__ abc argparse array ast asyncio base64 bisect calendar collections concurrent configparser contextlib copy csv ctypes " +
    "dataclasses datetime decimal difflib email enum errno fnmatch fractions functools gc getpass glob gzip hashlib heapq hmac html " +
    "http importlib inspect io ipaddress itertools json logging math mimetypes multiprocessing operator os pathlib pickle platform " +
    "pprint queue random re secrets select shlex shutil signal socket sqlite3 ssl stat statistics string struct subprocess sys " +
    "tarfile tempfile textwrap threading time timeit tkinter tomllib traceback types typing unicodedata unittest urllib uuid " +
    "venv warnings weakref webbrowser xml zipfile zlib zoneinfo"
  ).split(" "),
);
const NODE_STANDARD = new Set(
  "assert buffer child_process crypto events fs http https net os path process readline stream timers url util worker_threads zlib".split(" "),
);

/** Paquetes externos que importan los scripts. */
function dependencies(scripts: Record<string, string>): string[] {
  const found = new Set<string>();
  const local = new Set(Object.keys(scripts).map((f) => f.split("/").pop()!.replace(/\.\w+$/, "")));
  for (const [file, text] of Object.entries(scripts)) {
    if (file.endsWith(".py")) {
      for (const m of text.matchAll(/^[ \t]*(?:from[ \t]+(\w+)[\w.]*[ \t]+import|import[ \t]+([\w.]+(?:[ \t]*,[ \t]*[\w.]+)*))/gm)) {
        for (const name of (m[1] ?? m[2]).split(",").map((n) => n.trim().split(".")[0])) {
          if (!PYTHON_STANDARD.has(name) && !local.has(name)) found.add(name);
        }
      }
    } else if (/\.(js|mjs|ts)$/.test(file)) {
      for (const m of text.matchAll(/(?:from\s+|require\(\s*|import\(\s*)["']([^"'./][^"']*)["']/g)) {
        const name = m[1].startsWith("@") ? m[1].split("/").slice(0, 2).join("/") : m[1].split("/")[0];
        if (!name.startsWith("node:") && !NODE_STANDARD.has(name)) found.add(name);
      }
    }
  }
  return [...found].sort();
}

/** Reglas locales, sin IA y sin costo. */
export function validate(target: Target, context: Context = {}): Finding[] {
  const out: Finding[] = [];
  const error = (text: string, fix: string) => out.push({ level: "error", text, fix });
  const warn = (text: string, fix: string) => out.push({ level: "warn", text, fix });

  if (target.problem) {
    error(target.problem, "Abre el archivo y corrígelo.");
    return out;
  }
  const content = target.content.replace(/^﻿/, "");
  if (/^\s*\n---[ \t]*\r?\n[\s\S]*?\r?\n---/.test(content)) {
    error("El frontmatter no empieza en la primera línea", "Quita las líneas anteriores al primer ---.");
    return out;
  }
  const { data, problem } = readFrontmatter(content);
  if (problem) {
    error(problem, "Revisa comillas, sangrías y los dos puntos. Se puede corregir desde «Editar».");
    return out;
  }

  const text = (key: string) => (typeof data[key] === "string" ? (data[key] as string).trim() : "");
  const name = text("name");
  if (name && (name.length > LIMITS.name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name))) {
    warn("El nombre no cumple el formato de la especificación", "Usa hasta 64 minúsculas, números y guiones.");
  }
  if (name && name !== target.folder) {
    warn(`name («${name}») y la carpeta («${target.folder}») no coinciden`, "Usa el mismo nombre en los dos.");
  }

  const description = text("description");
  if (!description) {
    warn("Falta description", "Claude la necesita para saber cuándo usar la skill; claude.ai la exige.");
  } else {
    if (description.length > LIMITS.description) {
      warn("description pasa de 1 024 caracteres", "Acórtala: no se podrá subir a claude.ai.");
    }
    if (description.length + text("when_to_use").length > LIMITS.listing) {
      warn("description + when_to_use pasa de 1 536", "Claude Code la cortará. Deja lo importante al principio.");
    }
    if (description.length < 40 || !/cu[aá]ndo|[uú]sal[ao]|\busa\b|\bsi\b|\bante\b|\bwhen\b|\buse\b|\btrigger/i.test(description)) {
      warn("La descripción no deja claro cuándo usarla", "Añade frases que dirías al pedirlo: «Úsala cuando…».");
    }
    for (const other of context.others ?? []) {
      if (other.folder !== target.folder && similar(description, other.description)) {
        warn(`La descripción se parece mucho a la de «${other.folder}»`, "Claude puede confundirlas: hazlas más específicas.");
      }
    }
  }
  if (text("compatibility").length > LIMITS.compatibility) warn("compatibility pasa de 500 caracteres", "Acórtalo.");

  for (const key of Object.keys(data)) {
    if (known.includes(key)) continue;
    const near = known.find((k) => plainKey(k) === plainKey(key) || (key.length > 3 && distance(k, key) <= 2));
    if (near) warn(`Campo «${key}» desconocido: ¿querías «${near}»?`, "Claude Code ignora sin avisar los campos mal escritos.");
    else warn(`Campo «${key}» desconocido`, "Claude Code lo ignora. Si es un dato tuyo, ponlo en metadata.");
  }

  const lines = content.split("\n").length;
  if (lines > LIMITS.lines) warn(`SKILL.md tiene ${lines} líneas`, "Pasa el detalle a archivos en references/.");

  const missing = missingLinks(content, target.files);
  for (const path of missing.links) error(`Enlaza ${path}, que no existe`, "Crea el archivo o quita el enlace.");
  for (const path of missing.mentions) warn(`Menciona ${path}, que no existe`, "Créalo o corrige la ruta.");
  if (/(scripts|references|assets)\\\w/.test(content)) warn("Hay rutas con \\", "Usa / en las rutas, también en Windows.");

  const scripts = target.scripts ?? {};
  for (const [file, body] of Object.entries(scripts)) {
    if (file.endsWith(".sh") && !body.startsWith("#!")) {
      warn(`${file} no empieza con #!`, "Añade la línea, por ejemplo #!/usr/bin/env bash.");
    }
  }
  if (target.files.some((f) => f.endsWith(".sh"))) {
    warn("Trae scripts .sh", "En macOS o Linux necesitan permiso: chmod +x. Windows no permite comprobarlo.");
  }
  const undeclared = dependencies(scripts).filter((d) => !content.toLowerCase().includes(d.toLowerCase()));
  if (undeclared.length > 0) {
    warn(`Dependencias sin declarar: ${undeclared.join(", ")}`, "Nómbralas en SKILL.md para que Claude sepa qué instalar.");
  }

  const folder = target.folder.toLowerCase();
  if (context.personal?.some((p) => p.split("/").pop()!.toLowerCase() === folder)) {
    warn(
      "Tienes una skill personal con este nombre",
      "Ganará a la de un proyecto (Enterprise > personal > proyecto). Renombra una si no es lo que quieres.",
    );
  }
  return out;
}
