import { describe, expect, it } from "vitest";
import { buildContent, check, type Draft, FIELDS, toDraft } from "./form";
import { readFrontmatter } from "./skills";

const empty = (): Draft => ({ values: Object.fromEntries(FIELDS.map((f) => [f.key, ""])), body: "" });

const third = `---
# comentario propio
name: ajena
description: Hace algo
campo-desconocido: 3
allowed-tools:
  - Read
---

## Pasos
`;

describe("buildContent", () => {
  it("crea una skill nueva con los tipos correctos", () => {
    const draft = empty();
    Object.assign(draft.values, {
      name: "nueva",
      description: 'Úsala si piden: "revisar" # ya',
      "disable-model-invocation": "true",
      metadata: "autor: yo",
    });
    draft.body = "Hola";
    const { data, problem } = readFrontmatter(buildContent("", draft));
    expect(problem).toBeUndefined();
    expect(data).toEqual({
      name: "nueva",
      description: 'Úsala si piden: "revisar" # ya',
      metadata: { autor: "yo" },
      "disable-model-invocation": true,
    });
  });

  it("no cambia nada si no se edita", () => {
    expect(buildContent(third, toDraft(third, "ajena"))).toBe(third);
  });

  it("conserva comentarios, campos desconocidos y listas al editar", () => {
    const draft = toDraft(third, "ajena");
    draft.values.description = "Otra cosa";
    const result = buildContent(third, draft);
    expect(result).toContain("# comentario propio");
    expect(result).toContain("campo-desconocido: 3");
    expect(readFrontmatter(result).data).toMatchObject({ description: "Otra cosa", "allowed-tools": ["Read"] });
  });

  it("quita un campo vaciado y conserva CRLF", () => {
    const crlf = third.replace(/\n/g, "\r\n");
    const draft = toDraft(crlf, "ajena");
    draft.values["allowed-tools"] = "";
    const result = buildContent(crlf, draft);
    expect(result).not.toContain("allowed-tools");
    expect(result.replace(/\r\n/g, "")).not.toContain("\n");
  });

  it("añade frontmatter a un archivo que no lo tiene", () => {
    const draft = toDraft("# Solo texto\n", "sin-campos");
    draft.values.description = "d";
    expect(buildContent("# Solo texto\n", draft)).toBe("---\nname: sin-campos\ndescription: d\n---\n\n# Solo texto\n");
  });

  it("rechaza un mapa mal escrito", () => {
    const draft = empty();
    draft.values.metadata = "solo texto";
    expect(() => buildContent("", draft)).toThrow("metadata");
  });
});

describe("check", () => {
  const draft = (values: Record<string, string>, body = "") => ({ values: { ...empty().values, ...values }, body });

  it("exige nombre y descripción válidos", () => {
    expect(Object.keys(check(draft({}), null).errors)).toEqual(["name", "description"]);
    for (const name of ["Mala", "a--b", "-a", "a_b", "x".repeat(65)]) {
      expect(check(draft({ name, description: "d" }), null).errors.name, name).toBeDefined();
    }
    expect(check(draft({ name: "buena-2", description: "d" }), null).errors).toEqual({});
    expect(check(draft({ name: "buena", description: "x".repeat(1025) }), null).errors.description).toBeDefined();
  });

  it("solo avisa de un nombre raro que ya existía", () => {
    const result = check(draft({ name: "Ajena", description: "d" }), { name: "Ajena" });
    expect(result.errors).toEqual({});
    expect(result.warnings).toHaveLength(1);
  });

  it("avisa de instrucciones largas y campos de Claude Code", () => {
    const result = check(draft({ name: "a", description: "d", model: "inherit" }, "x\n".repeat(600)), null);
    expect(result.warnings).toHaveLength(2);
  });
});
