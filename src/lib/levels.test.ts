import { describe, expect, it } from "vitest";
import { addProject, EMPTY, parseLevels, projectName, removeProject } from "./levels";
import { formatTools, parseTools } from "./tools";

describe("niveles", () => {
  it("aguanta datos vacíos o dañados", () => {
    expect(parseLevels(null)).toEqual(EMPTY);
    expect(parseLevels("{roto")).toEqual(EMPTY);
    expect(parseLevels('{"level":"project","projects":["a",3],"project":"x"}')).toEqual({ level: "project", projects: ["a"], project: "a" });
  });

  it("añade sin repetir y quita", () => {
    const one = addProject(addProject(EMPTY, "C:\\x\\tienda"), "C:\\x\\tienda");
    expect(one.projects).toHaveLength(1);
    expect(projectName(one.project)).toBe("tienda");
    expect(removeProject(one, one.project)).toEqual({ level: "project", projects: [], project: "" });
  });
});

describe("herramientas", () => {
  it("no parte las reglas con paréntesis", () => {
    expect(parseTools("Read, Grep Bash(git add *) mcp__a__b")).toEqual(["Read", "Grep", "Bash(git add *)", "mcp__a__b"]);
  });

  it("conserva la forma de lista", () => {
    const list = "- Read\n- Bash(git add *)";
    expect(parseTools(list)).toEqual(["Read", "Bash(git add *)"]);
    expect(formatTools(["Read", "Grep"], list)).toBe("- Read\n- Grep");
    expect(formatTools(["Read", "Grep"], "Read")).toBe("Read Grep");
    expect(formatTools([], list)).toBe("");
  });
});
