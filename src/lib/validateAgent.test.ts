import { describe, expect, it } from "vitest";
import { toAgent } from "./agents";
import { validateAgent } from "./validateAgent";

const agent = (front: string, body = "Pasos.\n\n## Formato de salida\n1. Resumen\n2. Obstáculos encontrados", file = "a.md") =>
  toAgent({ file, path: file, content: `---\n${front}\n---\n\n${body}\n`, problem: null });
const texts = (front: string, body?: string, context = {}) => validateAgent(agent(front, body), context).map((f) => f.text).join(" | ");

describe("validador de agentes", () => {
  it("no encuentra nada en un agente bien hecho", () => {
    expect(validateAgent(agent("name: buscador\ndescription: Busca texto\ntools: Read, Grep, mcp__a__b, Bash(git log *)\nmodel: haiku\ncolor: blue"))).toEqual([]);
  });

  it("detecta lo que impide cargarlo", () => {
    expect(validateAgent(toAgent({ file: "a.md", path: "a.md", content: "\n---\nname: a\n---", problem: null }))[0].text).toContain("primera línea");
    expect(texts("name: a\ndescription: |\n  una\nsin sangría")).toContain("YAML");
    expect(texts("name: a:b")).toMatch(/no es válido.*Falta description/);
  });

  it("avisa de campos y valores mal escritos", () => {
    const found = texts("name: a\ndescription: d\nmaxturns: 2\ntools: Reed\nmodel: gpt\ncolor: negro\nmemory: todo");
    for (const part of ["«maxturns»", "«Reed»", "«gpt»", "«negro»", "memory «todo»"]) expect(found).toContain(part);
    expect(validateAgent(agent("name: a\ndescription: d\nmaxturns: 2"))[0].fix).toContain("maxTurns");
  });

  it("aplica los criterios sobre cuándo sirve un agente", () => {
    const found = texts("name: revisor\ndescription: Revisa código y ejecuta las pruebas\ntools: Read, Edit", "Eres un experto en Python.");
    for (const part of ["formato de salida", "obstáculos", "experto", "puede editar", "solo ejecuta pruebas"]) expect(found).toContain(part);
  });

  it("compara con los demás agentes", () => {
    const one = agent("name: x\ndescription: d\ncolor: red", undefined, "uno.md");
    const two = agent("name: x\ndescription: d\ncolor: red", undefined, "dos.md");
    const found = validateAgent(one, { peers: [one, two], others: [two], folders: { "uno.md": "C", "dos.md": "C" } }).map((f) => f.text).join(" | ");
    expect(found).toContain("en este nivel");
    expect(found).toContain("gana el de Proyecto");
    expect(found).toContain("repetido en la carpeta");
  });
});
