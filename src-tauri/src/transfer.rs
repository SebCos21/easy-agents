//! Mover skills: buscarlas en una carpeta o repositorio, importarlas, copiarlas y exportarlas.
//! Del origen solo se leen y copian archivos; nada se ejecuta. No se siguen enlaces.

use serde::Serialize;
use std::{
    fs,
    io::{self, Write},
    path::{Component, Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant},
};

use crate::library::{has_exact_skill_file, list_files, read_skill_file, APP_DIR};

const MAX_DEPTH: usize = 8;
const MAX_FOUND: usize = 300;
const MAX_SKILL_FILES: usize = 2000;
const MAX_SKILL_TOTAL: u64 = 100 * 1024 * 1024;
const CLONE_TIMEOUT: Duration = Duration::from_secs(180);

/// Qué hacer con la skill que se va a reemplazar (en la app: enviarla a la papelera).
pub type Discard<'a> = &'a dyn Fn(&Path) -> Result<(), String>;

#[derive(Serialize)]
pub struct Candidate {
    /// Ruta dentro del origen; vacía si el origen es la propia skill.
    pub relative: String,
    pub content: String,
    pub problem: Option<String>,
    pub files: Vec<String>,
}

/// Busca carpetas con `SKILL.md` dentro de `source`, sin entrar en la biblioteca.
pub fn scan(source: &Path, library: &Path) -> Result<Vec<Candidate>, String> {
    if !source.is_dir() {
        return Err("La carpeta de origen no existe".into());
    }
    let library = library.canonicalize().ok();
    let mut found = Vec::new();
    walk(source, "", 0, library.as_deref(), &mut found);
    found.sort_by(|a, b| a.relative.cmp(&b.relative));
    Ok(found)
}

fn walk(dir: &Path, relative: &str, depth: usize, library: Option<&Path>, out: &mut Vec<Candidate>) {
    if out.len() >= MAX_FOUND || depth > MAX_DEPTH {
        return;
    }
    if library.is_some() && dir.canonicalize().ok().as_deref() == library {
        return;
    }
    if has_exact_skill_file(dir) {
        let (content, problem) = read_skill_file(&dir.join("SKILL.md"));
        let mut files = Vec::new();
        list_files(dir, "", &mut files);
        files.sort();
        out.push(Candidate {
            relative: relative.to_owned(),
            content,
            problem,
            files,
        });
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        // `file_type` no sigue enlaces: un enlace a carpeta no cuenta como carpeta.
        let is_dir = entry.file_type().is_ok_and(|t| t.is_dir());
        if is_dir && !matches!(name.as_str(), ".git" | "node_modules" | APP_DIR) {
            let child = if relative.is_empty() { name } else { format!("{relative}/{name}") };
            walk(&entry.path(), &child, depth + 1, library, out);
        }
    }
}

/// Un nombre de carpeta válido en Windows y sin rutas.
pub(crate) fn check_name(name: &str) -> Result<(), String> {
    let mut parts = Path::new(name).components();
    let single = matches!(parts.next(), Some(Component::Normal(_))) && parts.next().is_none();
    let bad_char = name.chars().any(|c| c.is_control() || "<>:\"/\\|?*".contains(c));
    if single && !bad_char && !name.starts_with('.') && !name.ends_with(['.', ' ']) {
        Ok(())
    } else {
        Err(format!("«{name}» no sirve como nombre de carpeta"))
    }
}

/// Copia la carpeta `source` como `parent/name`. Si algo falla, el destino queda como estaba.
pub fn copy_skill(
    source: &Path,
    parent: &Path,
    name: &str,
    overwrite: bool,
    discard: Discard,
) -> Result<PathBuf, String> {
    check_name(name)?;
    if !has_exact_skill_file(source) {
        return Err(format!("{} no tiene SKILL.md", source.display()));
    }
    let fail = |e: io::Error| format!("No se puede copiar «{name}»: {e}");
    fs::create_dir_all(parent).map_err(fail)?;
    let target = parent.join(name);
    let real_source = source.canonicalize().map_err(fail)?;
    if parent.canonicalize().map_err(fail)?.starts_with(&real_source)
        || target.canonicalize().is_ok_and(|t| t == real_source)
    {
        return Err("El origen y el destino son la misma carpeta".into());
    }
    if target.exists() && !overwrite {
        return Err(format!("Ya existe «{name}» en el destino"));
    }

    let temp = parent.join(format!(".{name}.tmp"));
    if temp.exists() {
        fs::remove_dir_all(&temp).map_err(fail)?;
    }
    let mut budget = (MAX_SKILL_FILES, MAX_SKILL_TOTAL);
    let result = copy_tree(source, &temp, &mut budget)
        .and_then(|()| if target.exists() { discard(&target) } else { Ok(()) })
        .and_then(|()| fs::rename(&temp, &target).map_err(fail));
    if result.is_err() {
        let _ = fs::remove_dir_all(&temp);
    }
    result.map(|()| target)
}

fn copy_tree(from: &Path, to: &Path, budget: &mut (usize, u64)) -> Result<(), String> {
    let fail = |e: io::Error| format!("No se puede copiar {}: {e}", from.display());
    fs::create_dir(to).map_err(fail)?;
    for entry in fs::read_dir(from).map_err(fail)? {
        let entry = entry.map_err(fail)?;
        let kind = entry.file_type().map_err(fail)?;
        let destination = to.join(entry.file_name());
        if kind.is_dir() {
            if entry.file_name() != ".git" {
                copy_tree(&entry.path(), &destination, budget)?;
            }
        } else if kind.is_file() {
            let size = entry.metadata().map_err(fail)?.len();
            if budget.0 == 0 || size > budget.1 {
                return Err("La skill supera 2 000 archivos o 100 MB".into());
            }
            *budget = (budget.0 - 1, budget.1 - size);
            fs::copy(entry.path(), destination).map_err(fail)?;
        }
    }
    Ok(())
}

/// Importa las skills elegidas. Cada una es `(ruta dentro del origen, nombre de carpeta)`.
pub fn import(
    source: &Path,
    library: &Path,
    items: &[(String, String)],
    overwrite: bool,
    discard: Discard,
) -> Result<(), String> {
    for (relative, name) in items {
        let inside = Path::new(relative)
            .components()
            .all(|c| matches!(c, Component::Normal(_)));
        if !inside {
            return Err(format!("Ruta no válida: {relative}"));
        }
        copy_skill(&source.join(relative), library, name, overwrite, discard)?;
    }
    Ok(())
}

/// Carpeta de skills de un repositorio.
pub fn repo_skills(repo: &Path) -> Result<PathBuf, String> {
    if repo.is_dir() {
        Ok(repo.join(".claude").join("skills"))
    } else {
        Err("El repositorio de destino no existe".into())
    }
}

/// Guarda la skill como `.zip`, con su carpeta en la raíz.
pub fn export_zip(skill: &Path, name: &str, destination: &Path) -> Result<(), String> {
    check_name(name)?;
    let fail = |e: io::Error| format!("No se puede exportar: {e}");
    let parent = destination.parent().ok_or("Destino no válido")?;
    let real_skill = skill.canonicalize().map_err(fail)?;
    if parent.canonicalize().map_err(fail)?.starts_with(&real_skill) {
        return Err("Guarda el .zip fuera de la carpeta de la skill".into());
    }
    let mut files = Vec::new();
    list_files(skill, "", &mut files);
    let temp = destination.with_extension("zip.tmp");
    let write = || -> Result<(), String> {
        let mut zip = zip::ZipWriter::new(fs::File::create(&temp).map_err(fail)?);
        let options = zip::write::SimpleFileOptions::default();
        for file in &files {
            zip.start_file(format!("{name}/{file}"), options)
                .map_err(|e| e.to_string())?;
            zip.write_all(&fs::read(skill.join(file)).map_err(fail)?)
                .map_err(fail)?;
        }
        zip.finish().map_err(|e| e.to_string())?;
        fs::rename(&temp, destination).map_err(fail)
    };
    write().inspect_err(|_| {
        let _ = fs::remove_file(&temp);
    })
}

/// Solo direcciones `https://` de repositorios: nada que git pueda tomar como opción o comando.
pub fn check_url(url: &str) -> Result<(), String> {
    let rest = url.strip_prefix("https://").unwrap_or("");
    let valid = rest.split('/').filter(|p| !p.is_empty()).count() >= 3
        && rest
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-._~/".contains(c));
    if valid {
        Ok(())
    } else {
        Err("Escribe una dirección como https://github.com/usuario/repositorio".into())
    }
}

/// Descarga la última versión del repositorio en `into`, sin hooks ni enlaces.
pub fn clone(url: &str, into: &Path) -> Result<(), String> {
    check_url(url)?;
    let mut command = Command::new("git");
    command
        .args(["-c", "core.hooksPath=/dev/null", "-c", "core.symlinks=false"])
        .args(["-c", "protocol.allow=never", "-c", "protocol.https.allow=always"])
        .args(["clone", "--quiet", "--depth", "1", "--", url])
        .arg(into)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_LFS_SKIP_SMUDGE", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // sin ventana de consola
    }
    let mut child = command
        .spawn()
        .map_err(|e| format!("No se puede ejecutar git. ¿Está instalado? {e}"))?;
    let start = Instant::now();
    loop {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(status) if status.success() => return Ok(()),
            Some(_) => {
                return Err("No se pudo descargar. Revisa la dirección, la conexión y que el repositorio sea público.".into())
            }
            None if start.elapsed() > CLONE_TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("La descarga tardó más de 3 minutos".into());
            }
            None => std::thread::sleep(Duration::from_millis(200)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("easy-agents-t-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for dir in ["repo/skills/uno/scripts", "repo/.claude/skills/dos", "repo/node_modules/no", "biblioteca"] {
            fs::create_dir_all(root.join(dir)).unwrap();
        }
        for file in ["repo/skills/uno/SKILL.md", "repo/skills/uno/scripts/a.sh", "repo/.claude/skills/dos/SKILL.md", "repo/node_modules/no/SKILL.md"] {
            fs::write(root.join(file), file).unwrap();
        }
        root
    }

    fn delete(path: &Path) -> Result<(), String> {
        fs::remove_dir_all(path).map_err(|e| e.to_string())
    }

    #[test]
    fn finds_skills_and_imports_them() {
        let root = temp("importar");
        let (repo, library) = (root.join("repo"), root.join("biblioteca"));
        let found: Vec<String> = scan(&repo, &library).unwrap().into_iter().map(|c| c.relative).collect();
        assert_eq!(found, [".claude/skills/dos", "skills/uno"]);

        let items = [("skills/uno".to_string(), "uno".to_string())];
        import(&repo, &library, &items, false, &delete).unwrap();
        assert!(library.join("uno/scripts/a.sh").is_file());
        assert!(import(&repo, &library, &items, false, &delete).is_err());

        fs::write(library.join("uno/propio.txt"), "viejo").unwrap();
        import(&repo, &library, &items, true, &delete).unwrap();
        assert!(!library.join("uno/propio.txt").exists());
        assert!(!library.join(".uno.tmp").exists());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn keeps_the_old_skill_if_it_cannot_be_discarded() {
        let root = temp("conservar");
        let source = root.join("repo/skills/uno");
        let library = root.join("biblioteca");
        copy_skill(&source, &library, "uno", false, &delete).unwrap();
        fs::write(library.join("uno/propio.txt"), "viejo").unwrap();
        let fails = |_: &Path| Err("sin papelera".to_string());
        assert!(copy_skill(&source, &library, "uno", true, &fails).is_err());
        assert!(library.join("uno/propio.txt").exists());
        assert!(!library.join(".uno.tmp").exists());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn rejects_bad_names_paths_and_same_folder() {
        let root = temp("rechazos");
        let source = root.join("repo/skills/uno");
        let library = root.join("biblioteca");
        for name in ["..", "a/b", "a\\b", ".oculta", "punto.", ""] {
            assert!(copy_skill(&source, &library, name, false, &delete).is_err(), "{name}");
        }
        let escape = [("../repo/skills/uno".to_string(), "x".to_string())];
        assert!(import(&root.join("repo"), &library, &escape, false, &delete).is_err());
        assert!(copy_skill(&source, &root.join("repo/skills"), "uno", true, &delete).is_err());
        assert!(source.join("SKILL.md").exists());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn exports_a_zip_with_the_folder_inside() {
        let root = temp("zip");
        let destination = root.join("uno.zip");
        export_zip(&root.join("repo/skills/uno"), "uno", &destination).unwrap();
        let mut zip = zip::ZipArchive::new(fs::File::open(&destination).unwrap()).unwrap();
        let mut names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().into_owned()).collect();
        names.sort();
        assert_eq!(names, ["uno/SKILL.md", "uno/scripts/a.sh"]);
        drop(zip);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn only_accepts_https_repository_urls() {
        assert!(check_url("https://github.com/usuario/repo.git").is_ok());
        for url in ["--upload-pack=x", "ssh://github.com/a/b", "ext::sh -c x", "https://github.com", "https://github.com/a/b c", "https://u:p@github.com/a/b"] {
            assert!(check_url(url).is_err(), "{url}");
        }
    }
}
