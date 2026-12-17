import { describe, expect, it } from "vitest";
import { addProject, basePath, EMPTY, isReady, parseLevels, projectName, removeProject, setLibrary } from "./levels";
import { formatTools, parseTools } from "./tools";

describe("niveles", () => {
  it("aguanta datos vacíos o dañados", () => {
    expect(parseLevels(null)).toEqual(EMPTY);
    expect(parseLevels("{roto")).toEqual(EMPTY);
    // El nivel «proyecto» ya no se elige: lo guardado pasa a «para proyectos», con su lista de proyectos.
    expect(parseLevels('{"level":"project","projects":["a",3],"project":"x","library":""}')).toEqual({ level: "library", projects: ["a"], project: "a", library: "" });
  });

  it("pasa lo guardado por versiones anteriores a la biblioteca", () => {
    expect(parseLevels('{"level":"user","projects":["a"],"project":"a"}')).toEqual({ level: "library", projects: ["a"], project: "a", library: "" });
  });

  it("la biblioteca usa su carpeta como base", () => {
    expect(isReady(EMPTY)).toBe(false);
    const ready = setLibrary(EMPTY, "E:\\skills");
    expect(basePath(ready)).toBe("E:\\skills");
    expect(isReady(ready)).toBe(true);
    expect(isReady({ ...EMPTY, level: "user" })).toBe(true);
  });

  it("añade sin repetir y quita", () => {
    const one = addProject(addProject(EMPTY, "C:\\x\\tienda"), "C:\\x\\tienda");
    expect(one.projects).toHaveLength(1);
    expect(projectName(one.project)).toBe("tienda");
    expect(removeProject(one, one.project)).toEqual({ level: "project", projects: [], project: "", library: "" });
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
