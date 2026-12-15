import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import Review from "./Review";
import type { Candidate, Skill } from "./lib/skills";
import { type Finding, status, validate } from "./lib/validate";

interface Inspection {
  skills: (Candidate & { folder: string; scripts: Record<string, string> })[];
  structure: string[];
}

interface Report {
  folder: string;
  relative: string;
  findings: Finding[];
  official: string[];
  officialError: string;
}

export const LABEL = { ok: "✓ Correcta", warn: "⚠ Con avisos", error: "✕ Con errores" };

interface Props {
  library: string;
  /** En el nivel usuario, las skills no chocan consigo mismas. */
  userLevel: boolean;
  skills: Skill[];
  /** Skill elegida al entrar. */
  initial: string;
  onChanged: () => Promise<void>;
}

export default function Validator({ library, userLevel, skills, initial, onChanged }: Props) {
  const [chosen, setChosen] = useState(initial || (skills[0]?.folder ?? ""));
  const [reports, setReports] = useState<Report[] | null>(null);
  const [structure, setStructure] = useState<string[]>([]);
  const [checked, setChecked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(path: string, own = false) {
    setBusy(true);
    setError("");
    setReports(null);
    try {
      const inspection = await invoke<Inspection>("inspect_path", { path });
      const personal = own && userLevel ? [] : await invoke<string[]>("personal_skills");
      const others = skills.map((s) => ({ folder: s.folder, description: s.description }));
      const list: Report[] = [];
      for (const found of inspection.skills) {
        const report: Report = {
          folder: found.folder,
          relative: found.relative,
          findings: validate(found, { personal, others }),
          official: [],
          officialError: "",
        };
        const dir = found.relative ? `${path}/${found.relative}` : path;
        try {
          report.official = await invoke<string[]>("official_validate", { path: dir, folder: found.folder });
        } catch (e) {
          report.officialError = String(e);
        }
        list.push(report);
      }
      setStructure(inspection.structure);
      setReports(list);
      setChecked(path);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function chooseFolder() {
    const path = await open({ directory: true, title: "Skill, repositorio o plugin a revisar" });
    if (path) void run(path);
  }

  const skill = skills.find((s) => s.folder === chosen);

  return (
    <>
      <h1>Validador</h1>
      <p className="muted">«Validar» usa reglas locales y «claude plugin validate», sin gastar cupo. La IA solo actúa con sus botones.</p>
      <div className="row filters">
        <select value={chosen} aria-label="Skill de la biblioteca" onChange={(e) => setChosen(e.target.value)}>
          {skills.map((s) => (
            <option key={s.folder} value={s.folder}>
              {s.folder}
            </option>
          ))}
        </select>
        <button className="primary" disabled={busy || !skill} onClick={() => skill && void run(skill.path, true)}>
          Validar
        </button>
        <button disabled={busy} onClick={() => void chooseFolder()}>
          Revisar otra carpeta
        </button>
      </div>

      {busy && <p className="muted" role="status">Validando…</p>}
      {error && <p className="error" role="alert">✕ {error}</p>}
      {reports && <p className="muted small">{checked}</p>}

      {reports && structure.length > 0 && (
        <section className="panel">
          <h2>Organización de carpetas</h2>
          {structure.map((s) => (
            <p key={s} className="finding">
              <span className="badge error">✕ Error</span> {s}
            </p>
          ))}
        </section>
      )}
      {reports?.length === 0 && <p className="muted">No hay ninguna skill con SKILL.md en esa carpeta.</p>}

      {reports?.map((report) => {
        const own = status(report.findings);
        const overall = own === "ok" && report.official.length > 0 ? "warn" : own;
        return (
          <section className="panel" key={report.relative}>
            <h2>
              {report.folder} <span className={`badge ${overall}`}>{LABEL[overall]}</span>
            </h2>
            {report.findings.map((f) => (
              <div className="finding" key={f.text}>
                <span className={`badge ${f.level}`}>{f.level === "error" ? "✕ Error" : "⚠ Aviso"}</span>
                <span>
                  {f.text}
                  <br />
                  <span className="muted small">{f.fix}</span>
                </span>
              </div>
            ))}
            {report.findings.length === 0 && <p>Las reglas locales no encontraron nada.</p>}
            <h3>Validador oficial</h3>
            {report.officialError ? (
              <p className="muted">No se pudo ejecutar: {report.officialError}</p>
            ) : report.official.length === 0 ? (
              <p>✓ Sin errores ni avisos.</p>
            ) : (
              report.official.map((m) => (
                <p key={m} className="finding">
                  {m}
                </p>
              ))
            )}
          </section>
        );
      })}

      {skill && <Review key={skill.folder} userLevel={userLevel} library={library} skill={skill} skills={skills} onChanged={onChanged} />}
    </>
  );
}
