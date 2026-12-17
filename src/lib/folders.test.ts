import { describe, expect, it } from "vitest";
import { childrenOf, countIn, join, leaf, membersOf, moveTargets, parentOf, under } from "./folders";

const names = ["Diseño", "Diseño/Emil", "Diseño/Emil/Base", "Estudio"];
const items = { uno: "Diseño/Emil/Base", dos: "Diseño", tres: "Estudio" };

describe("carpetas dentro de carpetas", () => {
  it("separa la ruta", () => {
    expect(leaf("Diseño/Emil")).toBe("Emil");
    expect(parentOf("Diseño/Emil")).toBe("Diseño");
    expect(parentOf("Diseño")).toBe("");
    expect(join("Diseño", " Nueva ")).toBe("Diseño/Nueva");
    expect(join("", "Nueva")).toBe("Nueva");
  });

  it("no confunde carpetas con el mismo comienzo", () => {
    expect(under("Diseño/Emil", "Diseño")).toBe(true);
    expect(under("Diseño2", "Diseño")).toBe(false);
  });

  it("lista lo de dentro", () => {
    expect(childrenOf(names, "")).toEqual(["Diseño", "Estudio"]);
    expect(childrenOf(names, "Diseño")).toEqual(["Diseño/Emil"]);
    expect(countIn(items, "Diseño")).toBe(2);
    expect(membersOf(items, "Diseño/Emil").sort()).toEqual(["uno"]);
  });

  it("no ofrece mover a sí misma, a sus carpetas ni donde ya está", () => {
    expect(moveTargets(names, "Diseño/Emil")).toEqual(["Estudio"]);
    expect(moveTargets(names, "Estudio")).toEqual(["Diseño", "Diseño/Emil", "Diseño/Emil/Base"]);
  });
});
