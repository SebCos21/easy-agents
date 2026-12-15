/** Reglas locales para agentes. Fuentes: code.claude.com/docs/en/sub-agents y los criterios del usuario. */
import { type Agent, AGENT_FIELDS, COLORS } from "./agents";
import { readFrontmatter } from "./skills";
import { KNOWN_TOOLS, parseTools } from "./tools";
import { distance, type Finding } from "./validate";

export interface AgentContext {
  /** Agentes del mismo nivel, incluido el que se revisa. */
  peers?: Agent[];
  /** Agentes del otro nivel. */
  others?: Agent[];
  level?: "user" | "project";
  /** Carpeta de cada archivo del nivel. */
  folders?: Record<string, string>;
}

const KNOWN_FIELDS = [...AGENT_FIELDS.map((f) => f.key), "autoCompactWindow", "experimental"];
const TOOLS = [...KNOWN_TOOLS, "LSP", "TaskStop", "SendMessage", "ToolSearch", "EnterWorktree", "ExitWorktree", "Monitor", "Artifact", "ListPlugins", "ListSkills", "SearchPlugins", "SearchSkills", "REPL"];
const ENUMS: Record<string, string[]> = {
  permissionMode: ["default", "acceptEdits", "auto", "dontAsk", "bypassPermissions", "plan", "manual"],
  memory: ["user", "project", "local"],
  effort: ["low", "medium", "high", "xhigh", "max"],
  isolation: ["worktree"],
};

export function validateAgent(agent: Agent, { peers = [], others = [], level = "user", folders = {} }: AgentContext = {}): Finding[] {
  const findings: Finding[] = [];
  const error = (text: string, fix: string) => findings.push({ level: "error", text, fix });
  const warn = (text: string, fix: string) => findings.push({ level: "warn", text, fix });

  const content = agent.content.replace(/^﻿/, "");
  if (agent.problem && !content) {
    error(agent.problem, "Comprueba que el archivo sea texto UTF-8 y se pueda abrir.");
    return findings;
  }
  if (!/^---[ \t]*\r?\n/.test(content)) {
    error("La primera línea no es ---: Claude Code no carga el agente.", "Empieza el archivo con ---, sin líneas antes.");
    return findings;
  }
  const front = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(\r?\n|$)/m.exec(content);
  if (front && /^ *\t/m.test(front[1])) {
    error("Hay tabulaciones como sangría en el frontmatter.", "Usa espacios; las tabulaciones rompen el YAML.");
  }
  const { data, problem } = readFrontmatter(content);
  if (problem) {
    error(problem, "Las líneas de una descripción larga van con sangría debajo de «description: |».");
    return findings;
  }

  const text = (key: string) => (typeof data[key] === "string" ? (data[key] as string).trim() : "");
  const name = text("name");
  const description = text("description");
  if (!name) error("Falta name: Claude Code no carga este agente.", "Añade name al frontmatter.");
  else if (name.length > 256 || name.includes(":") || name.startsWith("-")) error(`name «${name}» no es válido.`, "Sin «:», sin empezar por «-» y hasta 256 caracteres.");
  else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) warn(`name «${name}» no sigue la forma habitual.`, "Usa minúsculas, números y guiones.");
  if (!description) error("Falta description: Claude Code no carga este agente.", "Di cuándo delegar en él.");

  for (const key of Object.keys(data)) {
    if (KNOWN_FIELDS.includes(key)) continue;
    const near = KNOWN_FIELDS.find((k) => k.toLowerCase() === key.toLowerCase() || distance(k.toLowerCase(), key.toLowerCase()) <= 2);
    warn(`Campo desconocido «${key}»: Claude Code lo ignora sin avisar.`, near ? `¿Querías escribir «${near}»?` : "Quítalo o revisa que las líneas de la descripción tengan sangría.");
  }

  const toolList = (key: string) => (Array.isArray(data[key]) ? (data[key] as unknown[]).map(String) : parseTools(text(key)));
  const tools = toolList("tools");
  for (const tool of [...tools, ...toolList("disallowedTools")]) {
    const base = tool.replace(/\(.*$/, "");
    if (base === "AskUserQuestion") warn("Claude Code no da AskUserQuestion a los agentes.", "Quítala.");
    else if (!base.startsWith("mcp__") && !TOOLS.includes(base)) warn(`Herramienta desconocida «${tool}».`, "Revisa el nombre; las de MCP empiezan por mcp__.");
  }
  const model = text("model");
  if (model && !["inherit", "haiku", "sonnet", "opus", "fable"].includes(model) && !model.startsWith("claude-")) {
    warn(`model «${model}» no es un alias ni un ID de modelo.`, "Usa haiku, sonnet, opus, fable, inherit o un ID claude-….");
  }
  const color = text("color");
  if (color && !(color in COLORS)) warn(`color «${color}» no existe.`, `Elige uno de: ${Object.keys(COLORS).join(", ")}.`);
  for (const [key, values] of Object.entries(ENUMS)) {
    if (data[key] != null && !values.includes(String(data[key]))) warn(`${key} «${String(data[key])}» no es válido.`, `Valores: ${values.join(", ")}.`);
  }
  if (data.permissionMode === "bypassPermissions") warn("bypassPermissions salta todos los permisos.", "Úsalo solo si entiendes el riesgo.");

  if (name) {
    const same = peers.filter((p) => p.file !== agent.file && p.name === name);
    if (same.length > 0) error(`Hay otro «${name}» en este nivel (${same[0].file}): solo se carga uno.`, "Cambia uno de los dos nombres.");
    if (others.some((o) => o.name === name)) {
      warn(`Hay un «${name}» en ${level === "user" ? "Proyecto" : "Usuario"}: en agentes gana el de Proyecto.`, "Si no es a propósito, cambia un nombre.");
    }
  }
  const folder = folders[agent.file];
  if (folder && color) {
    const twin = peers.find((p) => p.file !== agent.file && folders[p.file] === folder && p.color === color);
    if (twin) warn(`Color ${color} repetido en la carpeta «${folder}» (también «${twin.name}»).`, "Cambia el color de uno.");
  }

  const body = front ? content.slice(front[0].length).trim() : "";
  if (!body) error("No tiene indicación del sistema.", "Escribe debajo del frontmatter qué hace y cómo.");
  else {
    if (!/formato de (salida|respuesta)|output format|devuelve[^\n]*formato/i.test(body)) {
      warn("No define un formato de salida.", "Sin formato, el agente no sabe cuándo terminar. Es la mejora más importante.");
    }
    if (!/obst[aá]culo|obstacle/i.test(body)) warn("No pide reportar obstáculos.", "Añade «Obstáculos encontrados» al formato de salida.");
    if (/^(\W*)(eres|act[uú]a como|you are)[^.\n]*\b(experto|experta|expert)\b/i.test(body)) {
      warn("«Eres un experto en…» no aporta capacidades.", "Sustitúyelo por instrucciones concretas sobre la tarea.");
    }
  }

  const purpose = `${name} ${description}`.toLowerCase();
  if (/revis|review|investig|research|explor|audit|analiz/.test(purpose) && !/modific|corrig|arregl|refactor|fix|escrib/.test(purpose)) {
    if (tools.some((t) => /^(Edit|Write|NotebookEdit)/.test(t))) warn("Revisa o investiga, pero puede editar archivos.", "Quita Edit y Write.");
    else if (data.tools == null) warn("Revisa o investiga, pero hereda todas las herramientas.", "Para leer basta: Read, Grep, Glob.");
  }
  if (/(ejecut|corr|run)\w*[^.]{0,30}\b(pruebas|tests?)\b|test[- ]runner/.test(purpose)) {
    warn("Un agente que solo ejecuta pruebas esconde la salida que necesitas.", "Ejecuta las pruebas en el hilo principal.");
  }
  return findings;
}
