import { invoke } from "@tauri-apps/api/core";
import { ask, open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { type Candidate, type Found, repeatedNames, riskNotes, toFound } from "./lib/skills";

interface Props {
  library: string;
  /** Nivel donde se guardan. */
  level: string;
  existing: string[];
  onImported: () => Promise<void>;
}

/** Importa una carpeta de skill o las skills de un repositorio. */
export default function Import({ library, level, existing, onImported }: Props) {
  const [source, setSource] = useState("");
  const [root, setRoot] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setError("");
    setDone("");
    try {
      await action();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  function search(from: string) {
    if (!from.trim()) return;
    void run("Buscando…", async () => {
      setFound(null);
      const scan = await invoke<{ root: string; found: Candidate[] }>("scan_source", { library, source: from.trim() });
      const list = scan.found.map((c) => toFound(c, from.trim(), existing));
      setRoot(scan.root);
      setFound(list);
      // Las que reemplazarían algo, o repiten nombre, quedan sin marcar.
      const repeated = repeatedNames(list);
      setChosen(new Set(list.filter((f) => !f.exists && !repeated.includes(f.folder.toLowerCase())).map((f) => f.relative)));
    });
  }

  async function chooseFolder() {
    const path = await open({ directory: true, title: "Carpeta de la skill o del repositorio" });
    if (!path) return;
    setSource(path);
    search(path);
  }

  function importChosen() {
    const selection = (found ?? []).filter((f) => chosen.has(f.relative));
    void run("Importando…", async () => {
      const repeated = repeatedNames(selection);
      if (repeated.length > 0) throw `Marca solo una skill con el nombre: ${repeated.join(", ")}`;
      const replaced = selection.filter((f) => f.exists).map((f) => f.folder);
      if (replaced.length > 0) {
        const replace = await ask(`Se reemplazarán: ${replaced.join(", ")}. Las actuales se enviarán a la papelera.`, {
          title: "Reemplazar skills",
          kind: "warning",
        });
        if (!replace) return;
      }
      const items = selection.map((f) => ({ relative: f.relative, name: f.folder }));
      await invoke("import_skills", { library, root, items, overwrite: replaced.length > 0 });
      await onImported();
      setFound(null);
      setDone(`Importadas: ${selection.map((f) => f.folder).join(", ")}`);
    });
  }

  function toggle(relative: string) {
    const next = new Set(chosen);
    if (!next.delete(relative)) next.add(relative);
    setChosen(next);
  }

  return (
    <>
      <h1>Subir skills</h1>
      <p className="muted">Una carpeta con SKILL.md, o todas las skills de un repositorio. Se guardarán en <strong>{level}</strong>. Nada de lo descargado se ejecuta.</p>

      <form
        className="panel"
        onSubmit={(event) => {
          event.preventDefault();
          search(source);
        }}
      >
        <label htmlFor="source">Carpeta, repositorio local o dirección de GitHub</label>
        <div className="row">
          <input id="source" value={source} placeholder="https://github.com/usuario/repositorio" onChange={(e) => setSource(e.target.value)} />
          <button type="button" disabled={!!busy} onClick={() => void chooseFolder()}>
            Elegir carpeta
          </button>
          <button className="primary" disabled={!!busy || !source.trim()}>
            Buscar skills
          </button>
        </div>
      </form>

      {busy && <p className="muted" role="status">{busy}</p>}
      {error && <p className="error" role="alert">✕ {error}</p>}
      {done && <p className="notice" role="status">✓ {done}</p>}
      {found && found.length === 0 && <p className="muted">No hay ninguna carpeta con SKILL.md en ese origen.</p>}

      {found && found.length > 0 && (
        <section className="panel">
          <h2>Encontradas: {found.length}</h2>
          {found.map((skill) => (
            <label className="check" key={skill.relative}>
              <input type="checkbox" checked={chosen.has(skill.relative)} onChange={() => toggle(skill.relative)} />
              <span>
                <strong>{skill.folder}</strong> {skill.exists && <span className="warning">⚠ Ya está en este nivel</span>}{" "}
                {riskNotes(skill).map((note) => (
                  <span key={note} className="warning">
                    ⚠ {note}
                  </span>
                ))}
                {skill.problem && <span className="warning">⚠ {skill.problem}</span>}
                <br />
                <span className="muted small">{skill.description || "Sin descripción."}</span>
                <br />
                <span className="muted small">{skill.relative || "(carpeta elegida)"}</span>
              </span>
            </label>
          ))}
          <div className="row">
            <button className="primary" disabled={!!busy || chosen.size === 0} onClick={importChosen}>
              Importar seleccionadas ({chosen.size})
            </button>
          </div>
        </section>
      )}
    </>
  );
}
