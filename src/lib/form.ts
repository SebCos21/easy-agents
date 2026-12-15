import { isMap, parse, parseDocument, stringify } from "yaml";

/** "map": bloque YAML; "bool": true o false; "text": una línea; "long": varias. */
export type Kind = "text" | "long" | "bool" | "map" | "int" | "list" | "yaml";

export interface Field {
  key: string;
  kind: Kind;
  group: "required" | "portable" | "claude";
  hint: string;
  help: string;
  example: string;
  /** Valores entre los que se elige. */
  options?: string[];
  /** Admite un valor escrito fuera de la lista. */
  custom?: boolean;
  /** Se eligen herramientas. */
  tools?: boolean;
}

const HELP: Record<string, [string, string]> = {
  "name": ["El identificador de la skill y lo que escribes tras «/» para llamarla.", "revisar-pr"],
  "description": ["Qué hace y cuándo usarla. Claude decide con este texto si la activa.", "Revisa un pull request. Úsala cuando pidan revisar cambios o un PR."],
  "license": ["Licencia con la que compartes la skill.", "MIT"],
  "compatibility": ["Qué necesita para funcionar: programas, sistema o acceso a internet.", "Requiere git y Node 20 o superior"],
  "metadata": ["Datos tuyos, una línea «clave: valor» por dato. Claude Code no actúa sobre ellos.", "autor: ana\nversion: \"1.0\""],
  "allowed-tools": ["Herramientas que Claude puede usar sin pedirte permiso mientras usa la skill. Cuidado: amplía permisos.", "Read Grep"],
  "when_to_use": ["Más pistas de cuándo activarla: frases que tú dirías.", "Cuando pidan «mira mis cambios» o «¿está bien este PR?»"],
  "argument-hint": ["Ayuda que se ve al escribir el comando.", "[numero-de-pr]"],
  "arguments": ["Nombres de los datos que recibe, para usarlos como $nombre en las instrucciones.", "pr rama"],
  "disable-model-invocation": ["true: Claude no la activa solo; solo tú, con «/nombre».", "true para una skill que publica o despliega"],
  "user-invocable": ["false: solo la usa Claude; no aparece en el menú «/».", "false para conocimiento de fondo"],
  "disallowed-tools": ["Herramientas que se le quitan a Claude mientras usa la skill.", "AskUserQuestion"],
  "model": ["Modelo para el turno en que llamas la skill con «/».", "sonnet (o inherit para el actual)"],
  "effort": ["Cuánto razona: low, medium, high, xhigh o max.", "high"],
  "context": ["fork: la skill corre en un subagente, aparte de la conversación.", "fork"],
  "agent": ["Con context: fork, qué tipo de subagente la ejecuta.", "Explore"],
  "background": ["Con context: fork. false: Claude espera el resultado.", "false"],
  "hooks": ["Comandos automáticos atados a eventos mientras la skill actúa. Cuidado: ejecutan programas.", "PostToolUse:\n  - matcher: Edit\n    hooks:\n      - type: command\n        command: npm run lint"],
  "paths": ["La skill solo se activa al trabajar con archivos que coincidan.", "src/**/*.ts"],
  "shell": ["Intérprete de los comandos incluidos en la skill: bash o powershell.", "powershell"],
};

const field = (group: Field["group"], key: string, kind: Kind, hint: string): Field => ({
  group,
  key,
  kind,
  hint,
  help: HELP[key][0],
  example: HELP[key][1],
});

/** Fuentes: code.claude.com/docs/en/skills y agentskills.io/specification (14-12-2026). */
export const FIELDS: Field[] = [
  field("required", "name", "text", "Minúsculas, números y guiones. Es el nombre de la carpeta."),
  field("required", "description", "long", "Qué hace y cuándo usarla, con frases que tú dirías."),
  field("portable", "license", "text", "Apache-2.0"),
  field("portable", "compatibility", "text", "Requisitos del entorno"),
  field("portable", "metadata", "map", "autor: tu-nombre"),
  field("portable", "allowed-tools", "text", "Read Grep"),
  field("claude", "when_to_use", "long", "Frases que la activan"),
  field("claude", "argument-hint", "text", "[numero-de-pr]"),
  field("claude", "arguments", "text", "pr rama"),
  field("claude", "disable-model-invocation", "bool", ""),
  field("claude", "user-invocable", "bool", ""),
  field("claude", "disallowed-tools", "text", "AskUserQuestion"),
  field("claude", "model", "text", "inherit"),
  field("claude", "effort", "text", "low, medium, high, xhigh, max"),
  field("claude", "context", "text", "fork"),
  field("claude", "agent", "text", "Explore"),
  field("claude", "background", "bool", ""),
  field("claude", "hooks", "map", "PreToolUse:\n  - matcher: Bash"),
  field("claude", "paths", "text", "src/**/*.ts"),
  field("claude", "shell", "text", "bash o powershell"),
];

const CHOICES: Record<string, Pick<Field, "options" | "custom" | "tools">> = {
  "allowed-tools": { tools: true },
  "disallowed-tools": { tools: true },
  model: { options: ["inherit", "haiku", "sonnet", "opus", "fable"], custom: true },
  effort: { options: ["low", "medium", "high", "xhigh", "max"] },
  context: { options: ["fork"] },
  agent: { options: ["Explore", "Plan", "general-purpose"] },
  shell: { options: ["bash", "powershell"] },
};
for (const def of FIELDS) Object.assign(def, CHOICES[def.key]);

export const LIMITS = { name: 64, description: 1024, compatibility: 500, listing: 1536, lines: 500 };

export type Values = Record<string, string>;

export interface Draft {
  values: Values;
  body: string;
}

function split(content: string): { frontmatter: string; body: string } {
  const text = content.replace(/^﻿/, "").replace(/\r\n/g, "\n");
  const match = /^---[ \t]*\n([\s\S]*?)^---[ \t]*(\n|$)/m.exec(text);
  return match && match.index === 0
    ? { frontmatter: match[1], body: text.slice(match[0].length).replace(/^\n+/, "") }
    : { frontmatter: "", body: text };
}

/** Texto que muestra el formulario. Solo vale para un frontmatter que se puede leer. */
export function toDraft(content: string, folder: string, fields: Field[] = FIELDS): Draft {
  const { frontmatter, body } = split(content);
  const data = (parse(frontmatter) ?? {}) as Record<string, unknown>;
  const values: Values = {};
  for (const { key, kind } of fields) {
    const value = data[key];
    if (value == null) values[key] = "";
    else if (kind === "list" && Array.isArray(value)) values[key] = value.join(", ");
    else values[key] = typeof value === "object" ? stringify(value).trimEnd() : String(value);
  }
  values.name ||= folder;
  return { values, body };
}

function fieldValue({ key, kind }: Field, text: string, previous: unknown): unknown {
  if (kind === "bool") return text === "true" ? true : text === "false" ? false : text;
  if (kind === "int") return /^\d+$/.test(text) ? Number(text) : text;
  if (kind === "list") return text.split(/[\s,]+/).filter(Boolean);
  // Lo que ya era lista o mapa se sigue escribiendo como YAML.
  if (kind === "map" || kind === "yaml" || (previous != null && typeof previous === "object")) {
    let value: unknown;
    try {
      value = parse(text);
    } catch {
      throw new Error(`${key}: el YAML no se puede leer`);
    }
    if (kind === "map" && (value == null || typeof value !== "object" || Array.isArray(value))) {
      throw new Error(`${key}: escribe líneas como «clave: valor»`);
    }
    return value;
  }
  return text;
}

/**
 * Escribe SKILL.md cambiando solo los campos que difieren de `original`,
 * para conservar el orden, los comentarios y los campos que la app no conoce.
 */
export function buildContent(original: string, draft: Draft, fields: Field[] = FIELDS): string {
  const before = original ? toDraft(original, "", fields) : null;
  const doc = parseDocument(split(original).frontmatter);
  if (!isMap(doc.contents)) doc.contents = doc.createNode({}) as unknown as typeof doc.contents;

  for (const def of fields) {
    const text = draft.values[def.key]?.trim() ?? "";
    const present = doc.has(def.key);
    const unchanged = before && text === (before.values[def.key] ?? "").trim();
    // `name` puede venir de la carpeta sin estar escrito todavía.
    if (unchanged && (present || !text || def.group !== "required")) continue;
    if (!text) doc.delete(def.key);
    else doc.set(def.key, fieldValue(def, text, present ? doc.toJS()[def.key] : null));
  }

  const body = draft.body.replace(/\r\n/g, "\n").replace(/^\n+/, "");
  const result = `---\n${doc.toString({ lineWidth: 0 })}---\n\n${body}${body && !body.endsWith("\n") ? "\n" : ""}`;
  return original.includes("\r\n") ? result.replace(/\n/g, "\r\n") : result;
}

export interface Check {
  errors: Record<string, string>;
  warnings: string[];
}

/** `original` son los valores al abrir: una skill ajena con un nombre raro no queda bloqueada. */
export function check(draft: Draft, original: Values | null): Check {
  const value = (key: string) => (draft.values[key] ?? "").trim();
  const errors: Record<string, string> = {};
  const warnings: string[] = [];
  const name = value("name");

  if (!name) errors.name = "El nombre es obligatorio";
  else if (name.length > LIMITS.name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) {
    const message = "Hasta 64 caracteres: minúsculas, números y guiones sueltos entre ellos";
    if (name === original?.name) warnings.push(`name: ${message}`);
    else errors.name = message;
  }
  if (!value("description")) errors.description = "La descripción es obligatoria";
  else if (value("description").length > LIMITS.description) errors.description = "Máximo 1 024 caracteres";
  if (value("compatibility").length > LIMITS.compatibility) errors.compatibility = "Máximo 500 caracteres";

  if (value("description").length + value("when_to_use").length > LIMITS.listing) {
    warnings.push("Claude Code cortará description + when_to_use en 1 536 caracteres");
  }
  const lines = draft.body.split("\n").length;
  if (lines > LIMITS.lines) warnings.push(`Las instrucciones tienen ${lines} líneas: pasa el detalle a references/`);
  const own = FIELDS.filter((f) => f.group === "claude" && value(f.key)).map((f) => f.key);
  if (own.length > 0) warnings.push(`Con ${own.join(", ")} no se podrá subir a claude.ai`);
  return { errors, warnings };
}
