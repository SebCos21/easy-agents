import { useState } from "react";
import Animation from "./Animation";
import Cover from "./Cover";
import { riskNotes, type Skill } from "./lib/skills";

interface Props {
  skill: Skill;
  level: string;
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onCopy: () => void;
  onExport: () => void;
  onTags: (tags: string[]) => void;
  onChooseCover: () => void;
  onRemoveCover: () => void;
  onSaveScript: (script: string) => Promise<void>;
}

const show = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));

export default function Detail({ level, skill, onBack, onEdit, onDelete, onCopy, onExport, onTags, onChooseCover, onRemoveCover, onSaveScript }: Props) {
  const [tag, setTag] = useState("");
  const notes = riskNotes(skill);
  const fields = Object.entries(skill.fields).filter(([key]) => key !== "name" && key !== "description");

  return (
    <article>
      <button autoFocus onClick={onBack}>
        ← Skills
      </button>
      <h1 className="title">{skill.name} <span className="badge level">{level}</span></h1>
      <p className="muted">{skill.description || "Sin descripción."}</p>
      <p className="muted small">{skill.path}</p>
      {skill.problem && <p className="error">✕ {skill.problem}</p>}
      <div className="row">
        <button className="primary" onClick={onCopy}>
          Copiar a un repositorio
        </button>
        <button onClick={onExport}>Exportar .zip</button>
        <button onClick={onEdit}>Editar</button>
        <button className="danger" onClick={onDelete}>
          Eliminar
        </button>
      </div>

      <div className="columns">
        <div>
          {skill.cover && (
            <section className="panel">
              <h2>Así funciona</h2>
              <Cover cover={skill.cover} player />
            </section>
          )}
          <section className="panel">
            <h2>SKILL.md</h2>
            <pre>{skill.content}</pre>
          </section>
        </div>

        <div>
          {notes.length > 0 && (
            <section className="panel">
              <h2>Revísalo antes de usarla</h2>
              {notes.map((note) => (
                <p key={note} className="warning">
                  ⚠ {note}
                </p>
              ))}
              <p className="muted small">La app nunca ejecuta nada de una skill.</p>
            </section>
          )}

          <section className="panel">
            <h2>Etiquetas</h2>
            <ul className="chips">
              {skill.tags.map((t) => (
                <li key={t}>
                  <button className="chip" aria-label={`Quitar ${t}`} onClick={() => onTags(skill.tags.filter((x) => x !== t))}>
                    {t} ✕
                  </button>
                </li>
              ))}
            </ul>
            <form
              className="row"
              onSubmit={(event) => {
                event.preventDefault();
                if (tag.trim()) onTags([...skill.tags, tag]);
                setTag("");
              }}
            >
              <input value={tag} maxLength={30} aria-label="Nueva etiqueta" placeholder="Nueva etiqueta" onChange={(e) => setTag(e.target.value)} />
              <button>Añadir</button>
            </form>
          </section>

          <section className="panel">
            <h2>Portada</h2>
            <p className="muted small">Video, GIF, imagen o animación generada. Se guarda fuera de la skill.</p>
            <div className="row">
              <button onClick={onChooseCover}>{skill.cover ? "Cambiar" : "Subir archivo"}</button>
              {skill.cover && <button onClick={onRemoveCover}>Quitar</button>}
            </div>
            {/* Una animación no reemplaza a un archivo tuyo: primero hay que quitarlo. */}
            {(!skill.cover || skill.cover.script != null) && <Animation skill={skill} onSave={onSaveScript} />}
          </section>

          <section className="panel">
            <h2>Archivos</h2>
            <pre>{skill.files.join("\n")}</pre>
          </section>

          {fields.length > 0 && (
            <section className="panel">
              <h2>Otros campos</h2>
              <dl>
                {fields.map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{show(value)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>
      </div>
    </article>
  );
}
