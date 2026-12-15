import { buildContent, type Check, type Draft, type Field, type Kind, toDraft, type Values } from "./form";
import { readFrontmatter } from "./skills";

/** Lo que devuelve el backend por cada `.md` de la carpeta de agentes. */
export interface RawAgent {
  file: string;
  path: string;
  content: string;
  problem: string | null;
}

export interface Agent extends RawAgent {
  fields: Record<string, unknown>;
  name: string;
  description: string;
  model: string;
  color: string;
  /** Motivo por el que Claude Code no lo cargaría. */
  problem: string | null;
}

export const COLORS: Record<string, string> = {
  red: "#dc2626",
  blue: "#2563eb",
  green: "#16a34a",
  yellow: "#eab308",
  purple: "#9333ea",
  orange: "#ea580c",
  pink: "#db2777",
  cyan: "#0891b2",
};

type Extra = Pick<Field, "options" | "custom" | "tools">;

const field = (group: Field["group"], key: string, kind: Kind, hint: string, help: string, example: string, extra: Extra = {}): Field => ({
  group,
  key,
  kind,
  hint,
  help,
  example,
  ...extra,
});

const MODELS = ["inherit", "haiku", "sonnet", "opus", "fable"];

/** Fuente: code.claude.com/docs/en/sub-agents (15-12-2026). "portable" son los principales y "claude" los avanzados. */
export const AGENT_FIELDS: Field[] = [
  field("required", "name", "text", "Minúsculas, números y guiones.", "Identificador único. Puedes pedir «usa el agente …» o escribir @agent-nombre.", "revisor-de-codigo"),
  field("required", "description", "long", "Cuándo delegar en él y qué datos debe pasarle Claude.", "Claude lee esto para decidir si delega y qué le pide. Cuanto más concreta, mejor. Puedes incluir ejemplos de conversación.", "Revisa cambios de código. Usar después de editar; indícale qué archivos revisar."),
  field("portable", "tools", "text", "", "Herramientas que puede usar. Sin marcar ninguna, hereda todas. Dale solo las que necesite.", "Investigar: Read, Grep, Glob", { tools: true }),
  field("portable", "model", "text", "", "haiku para tareas rápidas, sonnet para el punto medio, opus para análisis complejos; inherit usa el de tu conversación.", "sonnet", { options: MODELS, custom: true }),
  field("portable", "color", "text", "", "Sirve para ver qué agente está activo. No se repite dentro de una carpeta.", "blue", { options: Object.keys(COLORS) }),
  field("claude", "disallowedTools", "text", "", "Herramientas que se le quitan.", "Edit, Write", { tools: true }),
  field("claude", "permissionMode", "text", "", "Cómo pide permisos. bypassPermissions los salta todos: úsalo solo si sabes por qué.", "plan", { options: ["default", "acceptEdits", "auto", "dontAsk", "bypassPermissions", "plan"] }),
  field("claude", "maxTurns", "int", "30", "Máximo de pasos antes de detenerse.", "30"),
  field("claude", "skills", "list", "resumen, revisar-pr", "Skills que se le cargan al empezar.", "revisar-pr"),
  field("claude", "mcpServers", "yaml", "- github", "Servidores MCP disponibles para él.", "- github"),
  field("claude", "hooks", "map", "PreToolUse:\n  - matcher: Bash", "Comandos automáticos mientras trabaja. Cuidado: ejecutan programas.", "PostToolUse:\n  - matcher: Edit\n    hooks:\n      - type: command\n        command: npm run lint"),
  field("claude", "memory", "text", "", "Dónde guarda lo que aprende entre conversaciones.", "project", { options: ["user", "project", "local"] }),
  field("claude", "background", "bool", "", "true: corre en segundo plano mientras sigues trabajando.", "true"),
  field("claude", "effort", "text", "", "Cuánto razona.", "high", { options: ["low", "medium", "high", "xhigh", "max"] }),
  field("claude", "isolation", "text", "", "worktree: trabaja en una copia aparte del repositorio.", "worktree", { options: ["worktree"] }),
  field("claude", "omitClaudeMd", "bool", "", "true: no recibe las instrucciones de CLAUDE.md.", "true"),
  field("claude", "initialPrompt", "long", "Primer mensaje", "Primer mensaje cuando se usa como sesión principal.", "Revisa los cambios sin confirmar."),
];

export const TEMPLATE = `Describe aquí la tarea del agente y cómo hacerla.

## Formato de salida

1. Resumen
2. Problemas críticos
3. Problemas importantes
4. Problemas menores
5. Recomendaciones
6. Estado de aprobación
7. Obstáculos encontrados: problemas de configuración o del entorno, soluciones alternativas, comandos que necesitaron indicadores especiales y dependencias que fallaron
`;

export const TOOL_TEMPLATES: [string, string][] = [
  ["Investigación", "Read, Grep, Glob"],
  ["Revisor", "Read, Grep, Glob, Bash"],
  ["Modifica código", "Read, Grep, Glob, Edit, Write, Bash"],
];

export function toAgent(raw: RawAgent): Agent {
  const { data, problem } = readFrontmatter(raw.content);
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const name = text(data.name);
  const description = text(data.description);
  return {
    ...raw,
    fields: data,
    name: name || raw.file.replace(/^.*\//, "").replace(/\.md$/i, ""),
    description,
    model: text(data.model),
    color: text(data.color),
    problem: raw.problem ?? problem ?? (!name ? "Falta name" : !description ? "Falta description" : null),
  };
}

export const toAgentDraft = (content: string, name: string): Draft => toDraft(content, name, AGENT_FIELDS);
export const buildAgent = (original: string, draft: Draft): string => buildContent(original, draft, AGENT_FIELDS);

const PROACTIVE = /\s*use proactively\.?/i;
export const isProactive = (description: string) => /proactively/i.test(description);

export function setProactive(description: string, on: boolean): string {
  if (!on) return description.replace(PROACTIVE, "").trim();
  if (isProactive(description)) return description;
  const text = description.trim();
  return text ? `${text}${/[.!?]$/.test(text) ? "" : "."} Use proactively.` : "Use proactively.";
}

/** Colores ya usados por los agentes de la misma carpeta. Sin carpeta no se comprueba. */
export function takenColors(agents: Agent[], items: Record<string, string>, folder: string, file: string | undefined): Record<string, string> {
  const taken: Record<string, string> = {};
  if (!folder) return taken;
  for (const agent of agents) {
    if (agent.file !== file && items[agent.file] === folder && agent.color) taken[agent.color] = agent.name;
  }
  return taken;
}

export function checkAgent(draft: Draft, original: Values | null, taken: Record<string, string>): Check {
  const value = (key: string) => (draft.values[key] ?? "").trim();
  const errors: Record<string, string> = {};
  const warnings: string[] = [];
  const name = value("name");

  if (!name) errors.name = "El nombre es obligatorio";
  else if (name.length > 256 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) {
    const message = "Minúsculas, números y guiones sueltos entre ellos";
    if (name === original?.name) warnings.push(`name: ${message}`);
    else errors.name = message;
  }
  if (!value("description")) errors.description = "La descripción es obligatoria";
  if (!draft.body.trim()) errors.body = "La indicación del sistema es obligatoria";
  const color = value("color");
  if (color && taken[color]) errors.color = `${color} ya lo usa «${taken[color]}» en esta carpeta`;
  if (value("maxTurns") && !/^[1-9]\d*$/.test(value("maxTurns"))) errors.maxTurns = "Un número entero mayor que 0";
  if (!value("tools")) warnings.push("Sin tools marcadas, hereda todas las herramientas");
  if (value("tools").includes("AskUserQuestion")) warnings.push("Claude Code no da AskUserQuestion a los agentes");
  if (value("permissionMode") === "bypassPermissions") warnings.push("bypassPermissions salta todos los permisos");
  return { errors, warnings };
}
