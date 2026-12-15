import { parse, stringify } from "yaml";

export const TOOL_GROUPS: [string, string[]][] = [
  ["Solo lectura", ["Read", "Grep", "Glob"]],
  ["Edición", ["Edit", "Write", "NotebookEdit"]],
  ["Ejecución", ["Bash", "PowerShell"]],
  ["Otras", ["WebFetch", "WebSearch", "TodoWrite", "Skill", "Agent", "AskUserQuestion"]],
];

export const KNOWN_TOOLS = TOOL_GROUPS.flatMap(([, tools]) => tools);

const isList = (value: string) => /^\s*-\s/.test(value);

/** Separa por espacios o comas, sin partir reglas como `Bash(git add *)`. Admite lista YAML. */
export function parseTools(value: string): string[] {
  if (isList(value)) {
    try {
      const list = parse(value) as unknown;
      if (Array.isArray(list)) return list.map(String);
    } catch {
      // Se trata como texto.
    }
  }
  return value.match(/(?:[^\s,()]|\([^)]*\)?)+/g) ?? [];
}

/** Mantiene la forma que ya tenía el campo: lista YAML o texto. */
export function formatTools(tools: string[], previous: string, separator = " "): string {
  if (tools.length === 0) return "";
  return isList(previous) ? stringify(tools).trimEnd() : tools.join(separator);
}
