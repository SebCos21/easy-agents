import { describe, expect, it } from "vitest";
import { status, type Target, validate } from "./validate";

const good = "---\nname: a\ndescription: Revisa notas largas. Úsala cuando pidan un resumen.\n---\nPasos";
const skill = (content = good, extra: Partial<Target> = {}): Target => ({ folder: "a", content, files: ["SKILL.md"], ...extra });
const texts = (t: Target, context = {}) => validate(t, context).map((f) => `${f.level}: ${f.text}`).join("\n");

describe("validate", () => {
  it("acepta una skill correcta", () => {
    expect(validate(skill())).toEqual([]);
    expect(status([])).toBe("ok");
  });

  it("marca como error lo que impide leerla", () => {
    expect(status(validate(skill("\n\n" + good)))).toBe("error");
    expect(status(validate(skill("---\nname: [a\n---\n")))).toBe("error");
    expect(texts(skill("", { problem: "SKILL.md pesa más de 1 MB" }))).toContain("error: SKILL.md pesa");
  });

  it("sugiere el campo bien escrito", () => {
    const content = good.replace("name: a", "name: a\nallowed_tools: Read\nautor: yo");
    expect(texts(skill(content))).toContain("¿querías «allowed-tools»?");
    expect(texts(skill(content))).toContain("Campo «autor» desconocido");
  });

  it("encuentra enlaces rotos y rutas de Windows", () => {
    const content = `${good}\n[guía](references/guia.md) y \`scripts/x.py\` y [web](https://a.b) y [ok](references/ok.md)\nscripts\\y.py`;
    const result = texts(skill(content, { files: ["SKILL.md", "references/ok.md"] }));
    expect(result).toContain("error: Enlaza references/guia.md");
    expect(result).toContain("warn: Menciona scripts/x.py");
    expect(result).toContain("rutas con");
    expect(result).not.toContain("a.b");
    expect(result).not.toContain("ok.md");
  });

  it("revisa scripts y dependencias", () => {
    const scripts = { "scripts/a.py": "import os, requests\nfrom PIL import Image", "scripts/b.sh": "echo" };
    const result = texts(skill(good, { files: Object.keys(scripts), scripts }));
    expect(result).toContain("Dependencias sin declarar: PIL, requests");
    expect(result).toContain("no empieza con #!");
    expect(result).toContain("Trae scripts .sh");
  });

  it("avisa de descripciones vagas, parecidas y de choques con una personal", () => {
    expect(texts(skill("---\ndescription: Cosas\n---\n"))).toContain("cuándo usarla");
    const description = "Revisa notas largas. Úsala cuando pidan un resumen.";
    expect(texts(skill(), { others: [{ folder: "b", description }], personal: ["A"] })).toMatch(/parece mucho[\s\S]*skill personal/);
  });
});
