import { describe, expect, it } from "vitest";
import { buildAgent, checkAgent, isProactive, setProactive, takenColors, TEMPLATE, toAgent, toAgentDraft } from "./agents";

const raw = (file: string, content: string) => toAgent({ file, path: file, content, problem: null });

describe("agentes", () => {
  it("avisa de lo que Claude Code no cargaría", () => {
    expect(raw("a/x.md", "---\ndescription: d\n---\n").problem).toBe("Falta name");
    expect(raw("a/x.md", "---\ndescription: d\n---\n").name).toBe("x");
    expect(raw("x.md", "---\nname: x\n---\n").problem).toBe("Falta description");
    expect(raw("x.md", "---\nname: x\ndescription: d\n---\n").problem).toBeNull();
  });

  it("escribe los tipos que espera el frontmatter", () => {
    const draft = toAgentDraft("", "");
    Object.assign(draft.values, { name: "r", description: "Revisa", tools: "Read, Grep", maxTurns: "5", skills: "uno, dos", background: "true" });
    draft.body = TEMPLATE;
    const content = buildAgent("", draft);
    expect(content).toContain("tools: Read, Grep\n");
    expect(content).toContain("maxTurns: 5\n");
    expect(content).toContain("skills:\n  - uno\n  - dos\n");
    expect(content).toContain("background: true\n");
    expect(toAgentDraft(content, "r").values.skills).toBe("uno, dos");
    expect(buildAgent(content, toAgentDraft(content, "r"))).toBe(content);
  });

  it("no deja repetir color en la carpeta", () => {
    const other = raw("b.md", "---\nname: b\ndescription: d\ncolor: blue\n---\n");
    const taken = takenColors([other], { "b.md": "Calidad" }, "Calidad", undefined);
    expect(taken).toEqual({ blue: "b" });
    expect(takenColors([other], { "b.md": "Calidad" }, "", undefined)).toEqual({});
    const draft = toAgentDraft("", "");
    Object.assign(draft.values, { name: "r", description: "d", color: "blue" });
    draft.body = "x";
    expect(checkAgent(draft, null, taken).errors.color).toContain("«b»");
  });

  it("activa y quita el uso automático", () => {
    const on = setProactive("Revisa código", true);
    expect(on).toBe("Revisa código. Use proactively.");
    expect(isProactive(on)).toBe(true);
    expect(setProactive(on, true)).toBe(on);
    expect(setProactive(on, false)).toBe("Revisa código.");
  });
});
