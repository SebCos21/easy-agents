import { invoke } from "@tauri-apps/api/core";
import { ask, open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { type Agent, toAgent } from "./lib/agents";
import { type Candidate, type Found, repeatedNames, riskNotes, toFound } from "./lib/skills";

interface Props {
  library: string;
  agentsDir: string;
  /** Nivel donde se guardan. */
  level: string;
  existing: string[];
  onImported: () => Promise<void>;
}

interface FoundAgent extends Agent {
  /** Nombre del archivo con el que se guardará. */
  filename: string;
  exists: boolean;
}

const RISKY = ["permissionMode", "hooks", "mcpServers"];

function agentNotes(agent: Agent): string[] {
  const notes = RISKY.filter((key) => agent.fields[key] != null).map((key) => `Define ${key}`);
  if (agent.fields.tools == null) notes.push("Hereda todas las herramientas");
  else if (/Bash|PowerShell|Write|Edit/.test(String(agent.fields.tools))) notes.push("Puede editar o ejecutar");
  return notes;
}

/** Importa skills y agentes de un .zip, una carpeta, un repositorio o un .md. */
export default function Import({ library, agentsDir, level, existing, onImported }: Props) {
  const [source, setSource] = useState("");
  const [root, setRoot] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [agents, setAgents] = useState<FoundAgent[]>([]);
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
      setAgents([]);
      const scan = await invoke<{ root: string; found: Candidate[]; agents: { relative: string; content: string }[] }>("scan_source", { library, source: from.trim() });
      const list = scan.found.map((c) => toFound(c, from.trim(), existing));
      const current = await invoke<{ file: string }[]>("list_agents", { dir: agentsDir });
      const taken = current.map((a) => a.file.toLowerCase());
      const incoming = scan.agents.map((c) => {
        const filename = c.relative.replace(/^.*\//, "");
        const agent = toAgent({ file: c.relative, path: c.relative, content: c.content, problem: null });
        return { ...agent, filename, exists: taken.includes(filename.toLowerCase()) };
      });
      setRoot(scan.root);
      setFound(list);
      setAgents(incoming);
      // Quedan sin marcar las que reemplazarían algo o repiten nombre, y los .md que no están en una carpeta «agents».
      const repeated = repeatedNames(list);
      const names = incoming.map((a) => a.filename.toLowerCase());
      const single = incoming.length === 1 && list.length === 0;
      setChosen(
        new Set([
          ...list.filter((f) => !f.exists && !repeated.includes(f.folder.toLowerCase())).map((f) => `s:${f.relative}`),
          ...incoming
            .filter((a) => !a.exists && names.indexOf(a.filename.toLowerCase()) === names.lastIndexOf(a.filename.toLowerCase()))
            .filter((a) => single || /(^|\/)agents?\//i.test(a.file))
            .map((a) => `a:${a.file}`),
        ]),
      );
    });
  }

  async function chooseFile() {
    const path = await open({ title: "Paquete o agente", filters: [{ name: "Zip o agente", extensions: ["zip", "md"] }] });
    if (!path) return;
    setSource(path);
    search(path);
  }

  async function chooseFolder() {
    const path = await open({ directory: true, title: "Carpeta o repositorio" });
    if (!path) return;
    setSource(path);
    search(path);
  }

  function importChosen() {
    const skills = (found ?? []).filter((f) => chosen.has(`s:${f.relative}`));
    const picked = agents.filter((a) => chosen.has(`a:${a.file}`));
    void run("Importando…", async () => {
      const repeated = repeatedNames(skills);
      if (repeated.length > 0) throw `Marca solo una skill con el nombre: ${repeated.join(", ")}`;
      const names = picked.map((a) => a.filename.toLowerCase());
      if (new Set(names).size !== names.length) throw "Marca solo un agente por nombre de archivo";
      const replaced = [...skills.filter((f) => f.exists).map((f) => f.folder), ...picked.filter((a) => a.exists).map((a) => a.filename)];
      if (replaced.length > 0) {
        const replace = await ask(`Se reemplazarán: ${replaced.join(", ")}. Lo actual se enviará a la papelera.`, {
          title: "Reemplazar",
          kind: "warning",
        });
        if (!replace) return;
      }
      if (skills.length > 0) {
        const items = skills.map((f) => ({ relative: f.relative, name: f.folder }));
        await invoke("import_skills", { library, root, items, overwrite: skills.some((f) => f.exists) });
      }
      if (picked.length > 0) {
        const items = picked.map((a) => ({ relative: a.file, name: a.filename }));
        await invoke("import_agents", { dir: agentsDir, root, items, overwrite: picked.some((a) => a.exists) });
      }
      await onImported();
      setFound(null);
      setAgents([]);
      setDone(`Importado: ${[...skills.map((f) => f.folder), ...picked.map((a) => a.name)].join(", ")}`);
    });
  }

  function toggle(key: string) {
    const next = new Set(chosen);
    if (!next.delete(key)) next.add(key);
    setChosen(next);
  }

  const total = (found?.length ?? 0) + agents.length;

  return (
    <>
      <h1>Subir</h1>
      <p className="muted">
        Skills y agentes desde un .zip que te compartieron, una carpeta, un repositorio o un .md. Se guardarán en <strong>{level}</strong>. Nada de lo descargado se ejecuta.
      </p>

      <form
        className="panel"
        onSubmit={(event) => {
          event.preventDefault();
          search(source);
        }}
      >
        <label htmlFor="source">.zip, .md, carpeta, repositorio local o dirección de GitHub</label>
        <div className="row">
          <input id="source" value={source} placeholder="https://github.com/usuario/repositorio" onChange={(e) => setSource(e.target.value)} />
          <button type="button" disabled={!!busy} onClick={() => void chooseFolder()}>
            Elegir carpeta
          </button>
          <button type="button" disabled={!!busy} onClick={() => void chooseFile()}>
            Elegir archivo
          </button>
          <button className="primary" disabled={!!busy || !source.trim()}>
            Buscar
          </button>
        </div>
      </form>

      {busy && <p className="muted" role="status">{busy}</p>}
      {error && <p className="error" role="alert">✕ {error}</p>}
      {done && <p className="notice" role="status">✓ {done}</p>}
      {found && total === 0 && <p className="muted">No hay skills ni agentes en ese origen.</p>}

      {found && total > 0 && (
        <section className="panel">
          <h2>Encontrado: {total}</h2>
          {found.map((skill) => (
            <label className="check" key={`s:${skill.relative}`}>
              <input type="checkbox" checked={chosen.has(`s:${skill.relative}`)} onChange={() => toggle(`s:${skill.relative}`)} />
              <span>
                <strong>{skill.folder}</strong> <span className="badge level">skill</span>{" "}
                {skill.exists && <span className="warning">⚠ Ya está en este nivel</span>}{" "}
                {riskNotes(skill).map((note) => (
                  <span key={note} className="warning">⚠ {note}</span>
                ))}
                {skill.problem && <span className="warning">⚠ {skill.problem}</span>}
                <br />
                <span className="muted small">{skill.description || "Sin descripción."}</span>
                <br />
                <span className="muted small">{skill.relative || "(carpeta elegida)"}</span>
              </span>
            </label>
          ))}
          {agents.map((agent) => (
            <label className="check" key={`a:${agent.file}`}>
              <input type="checkbox" checked={chosen.has(`a:${agent.file}`)} onChange={() => toggle(`a:${agent.file}`)} />
              <span>
                <strong>{agent.name}</strong> <span className="badge level">agente</span>{" "}
                {agent.exists && <span className="warning">⚠ Ya está en este nivel</span>}{" "}
                {agentNotes(agent).map((note) => (
                  <span key={note} className="warning">⚠ {note}</span>
                ))}
                {agent.problem && <span className="warning">⚠ {agent.problem}</span>}
                <br />
                <span className="muted small">{agent.description || "Sin descripción."}</span>
                <br />
                <span className="muted small">{agent.file}</span>
              </span>
            </label>
          ))}
          <div className="row">
            <button className="primary" disabled={!!busy || chosen.size === 0} onClick={importChosen}>
              Importar marcados ({chosen.size})
            </button>
          </div>
        </section>
      )}
    </>
  );
}
