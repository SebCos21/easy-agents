//! Agentes personalizados: un `.md` por agente en `.claude/agents` y sus subcarpetas.
//! `file` es su ruta relativa con `/`. Nunca se ejecuta nada de un agente.

use serde::Serialize;
use std::{
    fs,
    io::{self, Write},
    path::{Component, Path, PathBuf},
};

use crate::library::{has_exact_skill_file, APP_DIR};
use crate::transfer::{check_name, Discard};

const MAX_BYTES: u64 = 1024 * 1024;
const MAX_AGENTS: usize = 300;
/// Al buscar en un repositorio se miran muchos más `.md` (documentación, README) que agentes.
const MAX_WALK: usize = 20_000;
const MAX_DEPTH: usize = 8;

#[derive(Serialize)]
pub struct RawAgent {
    pub file: String,
    pub path: String,
    pub content: String,
    pub problem: Option<String>,
}

#[derive(Serialize)]
pub struct Candidate {
    /// Ruta dentro del origen.
    pub relative: String,
    pub content: String,
}

fn fail(e: io::Error) -> String {
    format!("No se puede guardar el agente: {e}")
}

fn read_text(path: &Path) -> Result<String, String> {
    if fs::metadata(path).map_err(|e| e.to_string())?.len() > MAX_BYTES {
        return Err("El archivo pesa más de 1 MB".into());
    }
    fs::read_to_string(path).map_err(|_| "No es un archivo de texto UTF-8".into())
}

fn is_markdown(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("md"))
}

/// Todos los `.md` de `dir`, sin seguir enlaces.
fn markdown(dir: &Path, prefix: &str, depth: usize, skip_skills: bool, limit: usize, out: &mut Vec<String>) {
    if depth > MAX_DEPTH || (skip_skills && has_exact_skill_file(dir)) {
        return;
    }
    for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
        if out.len() >= limit {
            return;
        }
        let Ok(kind) = entry.file_type() else { continue };
        let name = entry.file_name().to_string_lossy().into_owned();
        let relative = format!("{prefix}{name}");
        if kind.is_dir() && !matches!(name.as_str(), ".git" | "node_modules" | APP_DIR) {
            markdown(&entry.path(), &format!("{relative}/"), depth + 1, skip_skills, limit, out);
        } else if kind.is_file() && is_markdown(&entry.path()) {
            out.push(relative);
        }
    }
}

pub fn list(dir: &Path) -> Vec<RawAgent> {
    let mut files = Vec::new();
    markdown(dir, "", 0, false, MAX_AGENTS, &mut files);
    files.sort();
    files
        .into_iter()
        .map(|file| {
            let path = dir.join(&file);
            let (content, problem) = match read_text(&path) {
                Ok(content) => (content, None),
                Err(e) => (String::new(), Some(e)),
            };
            RawAgent { path: path.to_string_lossy().into_owned(), content, problem, file }
        })
        .collect()
}

/// Un archivo sin `name` y `description` en el frontmatter no es un agente.
fn looks_like_agent(content: &str) -> bool {
    let mut lines = content.trim_start_matches('\u{feff}').lines();
    if lines.next().is_none_or(|l| l.trim_end() != "---") {
        return false;
    }
    let front: Vec<_> = lines.take_while(|l| l.trim_end() != "---").collect();
    ["name:", "description:"].iter().all(|key| front.iter().any(|l| l.starts_with(key)))
}

/// Agentes que hay en una carpeta, un repositorio o un `.md` suelto.
pub fn scan(source: &Path) -> (PathBuf, Vec<Candidate>) {
    let (root, mut files) = if source.is_file() {
        let name = source.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let root = source.parent().unwrap_or(source).to_path_buf();
        (root, if is_markdown(source) { vec![name] } else { Vec::new() })
    } else {
        let mut files = Vec::new();
        markdown(source, "", 0, true, MAX_WALK, &mut files);
        (source.to_path_buf(), files)
    };
    files.sort();
    let found = files
        .into_iter()
        .filter_map(|relative| {
            let content = read_text(&root.join(&relative)).ok()?;
            looks_like_agent(&content).then_some(Candidate { relative, content })
        })
        .take(MAX_AGENTS)
        .collect();
    (root, found)
}

/// Ruta de un agente que ya existe dentro de `dir`.
pub fn check_file(dir: &Path, file: &str) -> Result<PathBuf, String> {
    let relative = Path::new(file);
    let path = dir.join(relative);
    let normal = relative.components().all(|c| matches!(c, Component::Normal(_)));
    let inside = || Some(path.canonicalize().ok()?.starts_with(dir.canonicalize().ok()?));
    if normal && is_markdown(relative) && path.is_file() && !path.is_symlink() && inside() == Some(true) {
        Ok(path)
    } else {
        Err(format!("No existe el agente «{file}»"))
    }
}

/// Nunca pisa un archivo que ya existe.
fn write_new(path: &Path, content: &str) -> Result<(), String> {
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(path).map_err(|e| match e.kind() {
        io::ErrorKind::AlreadyExists => "Ya existe un agente con ese nombre de archivo".to_string(),
        _ => fail(e),
    })?;
    file.write_all(content.as_bytes()).map_err(fail)
}

fn replace(path: &Path, content: &str) -> Result<(), String> {
    let temp = path.with_extension("md.tmp");
    fs::write(&temp, content).map_err(fail)?;
    fs::rename(&temp, path).map_err(|e| {
        let _ = fs::remove_file(&temp);
        fail(e)
    })
}

pub fn create(dir: &Path, name: &str, content: &str) -> Result<String, String> {
    check_name(name)?;
    let file = format!("{name}.md");
    write_new(&dir.join(&file), content)?;
    Ok(file)
}

/// Guarda y, con `name`, renombra el archivo dentro de su subcarpeta. Devuelve la ruta final.
/// `expected` es lo que se abrió: evita pisar cambios hechos fuera de la app.
pub fn save(dir: &Path, file: &str, content: &str, expected: &str, name: Option<&str>) -> Result<String, String> {
    let path = check_file(dir, file)?;
    if read_text(&path)? != expected {
        return Err("El agente cambió fuera de la app. Vuelve a abrir el editor.".into());
    }
    let mut target = file.to_owned();
    if let Some(name) = name {
        check_name(name)?;
        let parent = file.rfind('/').map_or("", |i| &file[..=i]);
        target = format!("{parent}{name}.md");
    }
    if target == file {
        replace(&path, content)?;
        return Ok(target);
    }
    // Solo cambiar mayúsculas es el mismo archivo en Windows.
    if target.eq_ignore_ascii_case(file) {
        replace(&path, content)?;
        fs::rename(&path, dir.join(&target)).map_err(fail)?;
    } else {
        write_new(&dir.join(&target), content)?;
        fs::remove_file(&path).map_err(fail)?;
    }
    Ok(target)
}

/// Copia un agente como `dir/name`. El que se reemplaza va a la papelera.
pub fn copy(source: &Path, dir: &Path, name: &str, overwrite: bool, discard: Discard) -> Result<PathBuf, String> {
    check_name(name)?;
    let content = read_text(source)?;
    fs::create_dir_all(dir).map_err(fail)?;
    let target = dir.join(name);
    if target.exists() {
        if target.canonicalize().ok() == source.canonicalize().ok() {
            return Err("El origen y el destino son el mismo archivo".into());
        }
        if !overwrite {
            return Err(format!("Ya existe «{name}» en el destino"));
        }
        discard(&target)?;
    }
    write_new(&target, &content)?;
    Ok(target)
}

#[cfg(test)]
mod tests {
    use super::*;

    const AGENT: &str = "---\nname: r\ndescription: d\n---\nx\n";

    #[test]
    fn creates_renames_and_finds_agents() {
        let root = std::env::temp_dir().join(format!("easy-agents-ag-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let dir = root.join("agents");
        fs::create_dir_all(dir.join("calidad")).unwrap();
        fs::create_dir_all(root.join("skill")).unwrap();
        fs::write(root.join("skill/SKILL.md"), AGENT).unwrap();
        fs::write(root.join("LEEME.md"), "# nada").unwrap();
        fs::write(dir.join("calidad/r.md"), AGENT).unwrap();

        assert!(create(&dir, "../x", "y").is_err());
        assert_eq!(create(&dir, "uno", AGENT).unwrap(), "uno.md");
        assert!(create(&dir, "uno", "otro").is_err());
        assert_eq!(save(&dir, "calidad/r.md", "nuevo", AGENT, Some("s")).unwrap(), "calidad/s.md");
        assert!(save(&dir, "calidad/s.md", "z", "viejo", None).is_err());
        assert!(save(&dir, "calidad/s.md", "z", "nuevo", Some("S")).is_ok());
        assert!(check_file(&dir, "../LEEME.md").is_err());
        assert_eq!(list(&dir).len(), 2);
        let (_, found) = scan(&root);
        assert_eq!(found.iter().map(|c| c.relative.as_str()).collect::<Vec<_>>(), ["agents/uno.md"]);
        assert_eq!(scan(&dir.join("uno.md")).1.len(), 1);
        assert!(copy(&dir.join("uno.md"), &dir, "uno.md", true, &|_| Ok(())).is_err());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn finds_agents_among_many_documents() {
        let root = std::env::temp_dir().join(format!("easy-agents-scan-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("docs")).unwrap();
        fs::create_dir_all(root.join("zz/.claude/agents")).unwrap();
        for n in 0..400 {
            fs::write(root.join(format!("docs/nota-{n}.md")), "# Nota\n").unwrap();
        }
        fs::write(root.join("zz/.claude/agents/revisor.md"), "---\nname: revisor\ndescription: Revisa\n---\nx\n").unwrap();
        let (_, found) = scan(&root);
        let _ = fs::remove_dir_all(&root);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].relative, "zz/.claude/agents/revisor.md");
    }
}
