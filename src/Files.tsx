import { invoke } from "@tauri-apps/api/core";
import { ask, open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";

interface Props {
  library: string;
  folder: string;
  files: string[];
  onChanged: () => Promise<void>;
  onDirty: (dirty: boolean) => void;
}

const DIRS = ["scripts", "references", "assets"];

/** Archivos de apoyo. Cada acción se guarda al momento, sin esperar a «Guardar». */
export default function Files({ library, folder, files, onChanged, onDirty }: Props) {
  const [dir, setDir] = useState("references");
  const [name, setName] = useState("");
  const [opened, setOpened] = useState<{ path: string; text: string; saved: string } | null>(null);
  const [error, setError] = useState("");

  async function run(action: () => Promise<void>) {
    setError("");
    try {
      await action();
    } catch (e) {
      setError(String(e));
    }
  }

  function openFile(path: string) {
    void run(async () => {
      if (opened && opened.text !== opened.saved) throw `Guarda o cierra antes ${opened.path}`;
      const text = await invoke<string>("read_skill_file", { library, folder, relative: path });
      setOpened({ path, text, saved: text });
    });
  }

  function createFile() {
    void run(async () => {
      await invoke("new_skill_file", { library, folder, dir, name: name.trim() });
      setName("");
      await onChanged();
      openFile(`${dir}/${name.trim()}`);
    });
  }

  function addFile() {
    void run(async () => {
      const source = await open({ title: `Añadir a ${dir}/` });
      if (!source) return;
      await invoke("add_skill_file", { library, folder, dir, source });
      await onChanged();
    });
  }

  function remove(path: string) {
    void run(async () => {
      if (!(await ask(`¿Enviar ${path} a la papelera?`, { title: "Eliminar archivo", kind: "warning" }))) return;
      await invoke("delete_skill_file", { library, folder, relative: path });
      if (opened?.path === path) close();
      await onChanged();
    });
  }

  function change(text: string) {
    if (!opened) return;
    setOpened({ ...opened, text });
    onDirty(text !== opened.saved);
  }

  function close() {
    setOpened(null);
    onDirty(false);
  }

  return (
    <section className="panel">
      <h2>Archivos de apoyo</h2>
      <p className="muted small">Pon el detalle largo en references/ y enlázalo desde las instrucciones.</p>
      {error && <p className="error" role="alert">✕ {error}</p>}

      <ul className="files">
        {files.filter((f) => f !== "SKILL.md").map((f) => (
          <li key={f}>
            <button type="button" className="link" onClick={() => openFile(f)}>
              {f}
            </button>
            <button type="button" aria-label={`Eliminar ${f}`} onClick={() => remove(f)}>
              ✕
            </button>
          </li>
        ))}
      </ul>

      <div className="row">
        <select value={dir} aria-label="Carpeta" onChange={(e) => setDir(e.target.value)}>
          {DIRS.map((d) => (
            <option key={d} value={d}>{d}/</option>
          ))}
        </select>
        <button type="button" onClick={addFile}>Añadir del equipo</button>
      </div>
      <div className="row">
        <input value={name} aria-label="Nombre del archivo nuevo" placeholder="guia.md" onChange={(e) => setName(e.target.value)} />
        <button type="button" disabled={!name.trim()} onClick={createFile}>Crear</button>
      </div>

      {opened && (
        <>
          <label className="field-label">{opened.path}</label>
          <textarea className="code" rows={10} value={opened.text} aria-label={opened.path} onChange={(e) => change(e.target.value)} />
          <div className="row">
            <button
              type="button"
              disabled={opened.text === opened.saved}
              onClick={() =>
                void run(async () => {
                  await invoke("write_skill_file", { library, folder, relative: opened.path, content: opened.text });
                  setOpened({ ...opened, saved: opened.text });
                  onDirty(false);
                })
              }
            >
              Guardar archivo
            </button>
            <button type="button" onClick={close}>Cerrar</button>
          </div>
        </>
      )}
    </section>
  );
}
