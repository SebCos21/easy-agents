import { describe, expect, it } from "vitest";
import { diagnosePrompt, evaluatePrompt, EVALUATE_SCHEMA, parseScript, toDiagnosis, toEvaluation, toLines } from "./ai";

const skill = { folder: "a", content: "---\nname: a\n---\nPasos", files: ["SKILL.md"] };
const others = [
  { folder: "a", description: "la misma" },
  { folder: "b", description: "otra cosa" },
];

describe("IA", () => {
  it("envía la skill y solo las demás como comparación", () => {
    const prompt = evaluatePrompt(skill, others);
    expect(prompt).toContain("Pasos");
    expect(prompt).toContain("- b: otra cosa");
    expect(prompt).not.toContain("la misma");
  });

  it("incluye el problema, los hallazgos y las personales al diagnosticar", () => {
    const prompt = diagnosePrompt(" no aparece ", skill, [], ["Falta description"], ["x"]);
    expect(prompt).toContain("no aparece");
    expect(prompt).toContain("- Falta description");
    expect(prompt).toContain("~/.claude/skills: x");
  });

  it("exige todos los datos de la evaluación", () => {
    const schema = JSON.parse(EVALUATE_SCHEMA);
    expect(schema.required).toEqual(Object.keys(schema.properties));
  });

  it("aguanta respuestas incompletas o raras", () => {
    const evaluation = toEvaluation({ verdict: "otro", phrases: [null, { text: "hazlo", activates: "si" }], suggestions: ["", 3, "x"] });
    expect(evaluation.verdict).toBe("skill");
    expect(evaluation.phrases).toEqual([{ text: "hazlo", activates: false }]);
    expect(evaluation.suggestions).toEqual(["x"]);
    expect(toDiagnosis({})).toEqual({ cause: "", steps: [], confidence: "baja" });
  });

  it("recorta el guion y descarta uno dañado", () => {
    const lines = toLines({ lines: Array(6).fill({ who: "pides", text: "x".repeat(60) }) });
    expect(lines).toHaveLength(4);
    expect(lines[0].text).toHaveLength(40);
    expect(parseScript("{roto")).toEqual([]);
    expect(parseScript(JSON.stringify({ lines: [{ who: "hace", text: "lee" }] }))).toEqual([{ who: "hace", text: "lee" }]);
  });
});
