import { describe, expect, it } from "vitest";
import { type Draft, FIELDS } from "./form";
import { applyAnswer, buildPrompt, SCHEMA } from "./generate";

const empty = (): Draft => ({ values: Object.fromEntries(FIELDS.map((f) => [f.key, ""])), body: "" });

describe("generar con IA", () => {
  it("pide todos los campos", () => {
    const schema = JSON.parse(SCHEMA);
    expect(Object.keys(schema.properties)).toHaveLength(FIELDS.length + 1);
  });

  it("envía lo que ya está escrito", () => {
    const draft = empty();
    expect(buildPrompt("haz algo", draft)).toContain("(vacío)");
    draft.values.license = "MIT";
    expect(buildPrompt("haz algo", draft)).toContain('"license": "MIT"');
  });

  it("no borra lo que la IA dejó vacío y dice qué cambió", () => {
    const draft = empty();
    draft.values.license = "MIT";
    const result = applyAnswer(draft, { name: "nueva", license: "", description: "d", body: "Pasos", extra: "x" });
    expect(result.changed).toEqual(["name", "description", "instrucciones"]);
    expect(result.draft.values.license).toBe("MIT");
    expect(result.draft.values.extra).toBeUndefined();
    expect(draft.values.name).toBe("");
  });
});
