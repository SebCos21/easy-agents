import { describe, expect, it } from "vitest";
import { filterSkills, repeatedNames, riskNotes, toFound, toSkill } from "./skills";

const skill = (content: string, extra: { files?: string[]; tags?: string[] } = {}) =>
  toSkill({ folder: "mi-skill", path: "x", content, problem: null, files: [], tags: [], cover: null, ...extra });

describe("toSkill", () => {
  it("lee nombre y descripción", () => {
    const s = skill("---\nname: otra\ndescription: Hace algo\n---\ncuerpo");
    expect(s).toMatchObject({ name: "otra", description: "Hace algo", problem: undefined });
  });

  it("acepta CRLF, BOM y descripción en bloque", () => {
    const s = skill("\uFEFF---\r\ndescription: >\r\n  Línea uno\r\n  línea dos\r\n---\r\n");
    expect(s.description).toBe("Línea uno línea dos");
  });

  it("usa el nombre de la carpeta si no hay frontmatter", () => {
    expect(skill("# Título\n---\nname: no\n---")).toMatchObject({ name: "mi-skill", problem: undefined });
  });

  it("avisa de un YAML roto", () => {
    expect(skill("---\nname: [sin cerrar\n---\n").problem).toBeDefined();
  });

  it("avisa de un frontmatter sin cerrar", () => {
    expect(skill("---\nname: a\n").problem).toBeDefined();
  });
});

describe("filterSkills", () => {
  const list = [
    skill("---\nname: revisar\ndescription: Revisa código\n---", { tags: ["calidad"] }),
    skill("---\nname: notas\ndescription: Redacta notas\n---"),
  ];
  const names = (text: string, tag = "") => filterSkills(list, { text, tag }).map((s) => s.name);

  it("ignora tildes y mayúsculas y exige todas las palabras", () => {
    expect(names("CODIGO revisa")).toEqual(["revisar"]);
    expect(names("codigo notas")).toEqual([]);
    expect(names("  ")).toHaveLength(2);
  });

  it("busca en etiquetas y filtra por una", () => {
    expect(names("calidad")).toEqual(["revisar"]);
    expect(names("", "calidad")).toEqual(["revisar"]);
    expect(names("notas", "calidad")).toEqual([]);
  });
});

describe("riskNotes", () => {
  it("avisa de scripts, hooks, permisos y comandos al cargar", () => {
    const risky = skill("---\nhooks: {}\nallowed-tools: Bash\n---\nRama: !`git branch`", {
      files: ["SKILL.md", "scripts/x.py"],
    });
    expect(riskNotes(risky)).toHaveLength(4);
    expect(riskNotes(skill("texto", { files: ["SKILL.md", "references/a.md"] }))).toEqual([]);
  });
});

describe("toFound", () => {
  const candidate = (relative: string, content = "") => ({ relative, content, problem: null, files: [] });

  it("usa la carpeta de origen y marca las que ya existen", () => {
    expect(toFound(candidate("skills/Uno"), "x", ["uno"])).toMatchObject({ folder: "Uno", exists: true });
  });

  it("nombra la skill que ocupa todo el origen", () => {
    expect(toFound(candidate("", "---\nname: mi-skill\n---"), "https://github.com/a/repo.git", []).folder).toBe("mi-skill");
    expect(toFound(candidate("", "---\nname: ../x\n---"), "https://github.com/a/repo.git", []).folder).toBe("repo");
    expect(toFound(candidate(""), "C:\\skills\\otra\\", []).folder).toBe("otra");
  });

  it("detecta nombres repetidos", () => {
    const found = ["a/uno", "b/UNO", "c/dos"].map((r) => toFound(candidate(r), "x", []));
    expect(repeatedNames(found)).toEqual(["uno"]);
  });
});
