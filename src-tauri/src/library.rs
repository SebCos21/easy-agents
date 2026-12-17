//! Biblioteca en disco. Nunca ejecuta nada de una skill ni escribe dentro de ella:
//! etiquetas y portadas van en `<biblioteca>/.easy-agents/`.

use serde::Serialize;
use std::{
    collections::BTreeMap,
    fs,
    path::{Component, Path, PathBuf},
    sync::OnceLock,
    time::UNIX_EPOCH,
};

const MAX_SKILL_BYTES: u64 = 1024 * 1024;
const MAX_COVER_BYTES: u64 = 50 * 1024 * 1024;
const MAX_FILES: usize = 500;
const MAX_SCRIPT_BYTES: usize = 4000;
/// `json` es el guion de una animación; no se puede subir como archivo.
const COVER_EXTENSIONS: [&str; 8] = ["mp4", "webm", "gif", "png", "jpg", "jpeg", "webp", "json"];
pub const APP_DIR: &str = ".easy-agents";

type Tags = BTreeMap<String, Vec<String>>;

/// Donde la app guarda etiquetas y portadas de cada nivel, fuera de `.claude`.
static META_BASE: OnceLock<PathBuf> = OnceLock::new();

pub fn set_meta_base(path: PathBuf) {
    let _ = META_BASE.set(path);
}

/// Sin carpeta de datos (pruebas), queda junto a las skills.
pub(crate) fn meta_dir(root: &Path) -> PathBuf {
    match META_BASE.get() {
        Some(base) => base.join(key(root)),
        None => root.join(APP_DIR),
    }
}

/// Nombre estable para una ruta (FNV-1a), igual con `\\` o `/` y sin importar mayúsculas.
fn key(root: &Path) -> String {
    let path = root.to_string_lossy().replace('\\', "/").to_lowercase();
    let hash = path.trim_end_matches('/').bytes().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3)
    });
    format!("{hash:016x}")
}

/// Al importar de una biblioteca antigua, trae sus etiquetas y portadas.
pub fn carry_metadata(source: &Path, root: &Path, from: &str, to: &str) -> Result<(), String> {
    let old = source.join(APP_DIR);
    if old == meta_dir(root) || !old.is_dir() {
        return Ok(());
    }
    crate::folders::carry(&old, root, from, to)?;
    if let Some(list) = read_tags_in(&old)?.remove(from) {
        set_tags(root, to, list)?;
    }
    if find_cover(root, to).is_some() {
        return Ok(());
    }
    if let Some(cover) = covers_in(&old.join("portadas"), from).into_iter().next() {
        let fail = |e: std::io::Error| format!("No se puede copiar la portada: {e}");
        let ext = extension(&cover).ok_or("Portada no válida")?;
        // Puede venir de otra persona: mismos límites que al ponerla a mano.
        let limit = if ext == "json" { MAX_SCRIPT_BYTES as u64 } else { MAX_COVER_BYTES };
        if fs::metadata(&cover).map_err(fail)?.len() > limit {
            return Err("La portada pesa demasiado".into());
        }
        fs::create_dir_all(covers_dir(root)).map_err(fail)?;
        fs::copy(&cover, covers_dir(root).join(format!("{to}.{ext}"))).map_err(fail)?;
    }
    Ok(())
}

#[derive(Serialize)]
pub struct Cover {
    pub path: String,
    /// Fecha de modificación: cambia la dirección al reemplazar la portada.
    pub version: u64,
    /// Guion de la animación, si la portada es una.
    pub script: Option<String>,
}

#[derive(Serialize)]
pub struct RawSkill {
    pub folder: String,
    pub path: String,
    pub content: String,
    /// Motivo por el que no se pudo leer SKILL.md.
    pub problem: Option<String>,
    pub files: Vec<String>,
    pub tags: Vec<String>,
    pub cover: Option<Cover>,
}

/// Devuelve cada subcarpeta directa de `root` que contiene un archivo `SKILL.md`.
pub fn read(root: &Path) -> Result<Vec<RawSkill>, String> {
    let entries = fs::read_dir(root).map_err(|e| format!("No se puede leer la carpeta: {e}"))?;
    let tags = read_tags(root)?;
    let mut skills = Vec::new();
    for entry in entries.flatten() {
        let dir = entry.path();
        if !dir.is_dir() || !has_exact_skill_file(&dir) {
            continue;
        }
        let folder = entry.file_name().to_string_lossy().into_owned();
        let (content, problem) = read_skill_file(&dir.join("SKILL.md"));
        let mut files = Vec::new();
        list_files(&dir, "", &mut files);
        files.sort();
        skills.push(RawSkill {
            path: dir.to_string_lossy().into_owned(),
            content,
            problem,
            files,
            tags: tags.get(&folder).cloned().unwrap_or_default(),
            cover: find_cover(root, &folder),
            folder,
        });
    }
    Ok(skills)
}

pub(crate) fn read_skill_file(file: &Path) -> (String, Option<String>) {
    if fs::metadata(file).is_ok_and(|m| m.len() > MAX_SKILL_BYTES) {
        return (String::new(), Some("SKILL.md pesa más de 1 MB".into()));
    }
    match fs::read(file) {
        Ok(bytes) => (String::from_utf8_lossy(&bytes).into_owned(), None),
        Err(e) => (String::new(), Some(format!("No se puede leer SKILL.md: {e}"))),
    }
}

/// Windows no distingue mayúsculas en las rutas, Claude Code exige `SKILL.md` exacto.
pub(crate) fn has_exact_skill_file(dir: &Path) -> bool {
    fs::read_dir(dir).is_ok_and(|entries| {
        entries
            .flatten()
            .any(|e| e.file_name() == "SKILL.md" && e.path().is_file())
    })
}

/// Rutas relativas con `/`. No sigue enlaces simbólicos.
pub(crate) fn list_files(dir: &Path, prefix: &str, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        if out.len() >= MAX_FILES {
            return;
        }
        let Ok(kind) = entry.file_type() else { continue };
        let name = format!("{prefix}{}", entry.file_name().to_string_lossy());
        if kind.is_dir() {
            list_files(&entry.path(), &format!("{name}/"), out);
        } else {
            out.push(name);
        }
    }
}

/// `folder` debe ser el nombre de una skill de la biblioteca, nunca una ruta.
pub(crate) fn check_folder(root: &Path, folder: &str) -> Result<(), String> {
    let mut parts = Path::new(folder).components();
    let single = matches!(parts.next(), Some(Component::Normal(_))) && parts.next().is_none();
    if single && has_exact_skill_file(&root.join(folder)) {
        Ok(())
    } else {
        Err(format!("No existe la skill «{folder}» en la biblioteca"))
    }
}

fn tags_file(root: &Path) -> PathBuf {
    meta_dir(root).join("etiquetas.json")
}

/// Un archivo dañado es un error: tratarlo como vacío borraría las etiquetas al guardar.
pub(crate) fn read_tags(root: &Path) -> Result<Tags, String> {
    read_tags_in(&meta_dir(root))
}

fn read_tags_in(dir: &Path) -> Result<Tags, String> {
    match fs::read(dir.join("etiquetas.json")) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|e| format!("El archivo de etiquetas está dañado: {e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Tags::new()),
        Err(e) => Err(format!("No se pueden leer las etiquetas: {e}")),
    }
}

fn write_tags(root: &Path, tags: &Tags) -> Result<(), String> {
    let fail = |e: std::io::Error| format!("No se pueden guardar las etiquetas: {e}");
    fs::create_dir_all(meta_dir(root)).map_err(fail)?;
    let temp = tags_file(root).with_extension("tmp");
    let json = serde_json::to_vec_pretty(tags).map_err(|e| e.to_string())?;
    fs::write(&temp, json).map_err(fail)?;
    fs::rename(&temp, tags_file(root)).map_err(fail)
}

/// Lleva etiquetas y portada al nuevo nombre, o las descarta si la skill se elimina.
pub(crate) fn move_metadata(
    root: &Path,
    from: &str,
    to: Option<&str>,
    discard: crate::transfer::Discard,
) -> Result<(), String> {
    let mut tags = read_tags(root)?;
    if let Some(list) = tags.remove(from) {
        if let Some(to) = to {
            tags.insert(to.to_owned(), list);
        }
        write_tags(root, &tags)?;
    }
    crate::folders::follow(root, from, to)?;
    for cover in cover_files(root, from) {
        match (to, extension(&cover)) {
            (Some(to), Some(ext)) => fs::rename(&cover, covers_dir(root).join(format!("{to}.{ext}")))
                .map_err(|e| format!("No se puede mover la portada: {e}"))?,
            _ => discard(&cover)?,
        }
    }
    Ok(())
}

pub fn set_tags(root: &Path, folder: &str, list: Vec<String>) -> Result<(), String> {
    check_folder(root, folder)?;
    let mut clean: Vec<String> = list
        .iter()
        .map(|t| t.trim().to_lowercase())
        .filter(|t| !t.is_empty())
        .collect();
    clean.sort();
    clean.dedup();

    let mut tags = read_tags(root)?;
    if clean.is_empty() {
        tags.remove(folder);
    } else {
        tags.insert(folder.to_owned(), clean);
    }
    write_tags(root, &tags)
}

pub(crate) fn covers_dir(root: &Path) -> PathBuf {
    meta_dir(root).join("portadas")
}

pub(crate) fn cover_files(root: &Path, folder: &str) -> Vec<PathBuf> {
    covers_in(&covers_dir(root), folder)
}

fn covers_in(dir: &Path, folder: &str) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.file_stem().is_some_and(|s| s == folder) && extension(p).is_some())
        .collect()
}

pub(crate) fn extension(path: &Path) -> Option<String> {
    let ext = path.extension()?.to_str()?.to_lowercase();
    COVER_EXTENSIONS.contains(&ext.as_str()).then_some(ext)
}

fn find_cover(root: &Path, folder: &str) -> Option<Cover> {
    let path = cover_files(root, folder).into_iter().next()?;
    let version = fs::metadata(&path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64);
    let script = if extension(&path).as_deref() == Some("json") {
        fs::read_to_string(&path).ok()
    } else {
        None
    };
    Some(Cover {
        script,
        path: path.to_string_lossy().into_owned(),
        version,
    })
}

/// Copia `source` como portada. La anterior se quita solo si la copia salió bien.
pub fn set_cover(root: &Path, folder: &str, source: &Path) -> Result<(), String> {
    check_folder(root, folder)?;
    let ext = extension(source)
        .filter(|e| e != "json")
        .ok_or("La portada debe ser MP4, WebM, GIF, PNG, JPG o WebP")?;
    let fail = |e: std::io::Error| format!("No se puede guardar la portada: {e}");
    if fs::metadata(source).map_err(fail)?.len() > MAX_COVER_BYTES {
        return Err("La portada pesa más de 50 MB".into());
    }
    let dir = covers_dir(root);
    fs::create_dir_all(&dir).map_err(fail)?;
    let temp = dir.join(format!("{folder}.tmp"));
    fs::copy(source, &temp).map_err(fail)?;
    remove_cover(root, folder)?;
    // No usar `with_extension`: una carpeta como "a.b" perdería el ".b".
    fs::rename(&temp, dir.join(format!("{folder}.{ext}"))).map_err(fail)
}

/// Guarda el guion de una animación como portada.
pub fn set_cover_script(root: &Path, folder: &str, script: &str) -> Result<(), String> {
    check_folder(root, folder)?;
    if script.len() > MAX_SCRIPT_BYTES || serde_json::from_str::<serde_json::Value>(script).is_err() {
        return Err("El guion no es válido".into());
    }
    let fail = |e: std::io::Error| format!("No se puede guardar la portada: {e}");
    let dir = covers_dir(root);
    fs::create_dir_all(&dir).map_err(fail)?;
    let temp = dir.join(format!("{folder}.tmp"));
    fs::write(&temp, script).map_err(fail)?;
    remove_cover(root, folder)?;
    fs::rename(&temp, dir.join(format!("{folder}.json"))).map_err(fail)
}

/// Solo borra la copia que la app guardó en `.easy-agents/portadas`.
pub fn remove_cover(root: &Path, folder: &str) -> Result<(), String> {
    check_folder(root, folder)?;
    for file in cover_files(root, folder) {
        fs::remove_file(file).map_err(|e| format!("No se puede quitar la portada: {e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_library(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("easy-agents-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("buena").join("scripts")).unwrap();
        fs::write(root.join("buena/SKILL.md"), "hola").unwrap();
        fs::write(root.join("buena/scripts/a.py"), "").unwrap();
        root
    }

    #[test]
    fn lists_only_folders_with_exact_skill_file() {
        let root = temp_library("lista");
        for (folder, file) in [("minusculas", "skill.md"), ("otra", "nota.md")] {
            fs::create_dir_all(root.join(folder)).unwrap();
            fs::write(root.join(folder).join(file), "hola").unwrap();
        }
        fs::write(root.join("SKILL.md"), "suelto en la raíz").unwrap();

        let skills = read(&root).unwrap();
        fs::remove_dir_all(&root).unwrap();

        assert_eq!(skills.len(), 1);
        assert_eq!(skills[0].content, "hola");
        assert_eq!(skills[0].files, ["SKILL.md", "scripts/a.py"]);
    }

    #[test]
    fn saves_tags_without_touching_the_skill() {
        let root = temp_library("etiquetas");
        set_tags(&root, "buena", vec![" Código ".into(), "código".into(), "".into()]).unwrap();
        let skills = read(&root).unwrap();
        assert_eq!(skills[0].tags, ["código"]);
        assert_eq!(skills[0].files.len(), 2);

        fs::write(tags_file(&root), "{roto").unwrap();
        assert!(set_tags(&root, "buena", vec!["x".into()]).is_err());
        assert_eq!(fs::read_to_string(tags_file(&root)).unwrap(), "{roto");
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn replaces_and_removes_the_cover() {
        let root = temp_library("portada");
        let (png, gif) = (root.join("a.png"), root.join("b.GIF"));
        fs::write(&png, "1").unwrap();
        fs::write(&gif, "2").unwrap();

        set_cover(&root, "buena", &png).unwrap();
        set_cover(&root, "buena", &gif).unwrap();
        assert_eq!(cover_files(&root, "buena").len(), 1);
        assert!(read(&root).unwrap()[0].cover.as_ref().unwrap().path.ends_with("buena.gif"));
        assert!(set_cover(&root, "buena", &root.join("buena/SKILL.md")).is_err());

        remove_cover(&root, "buena").unwrap();
        assert!(read(&root).unwrap()[0].cover.is_none());
        assert!(gif.exists());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn saves_an_animation_script_as_cover() {
        let root = temp_library("guion");
        fs::write(root.join("x.json"), "{}").unwrap();
        assert!(set_cover(&root, "buena", &root.join("x.json")).is_err());
        assert!(set_cover_script(&root, "buena", "{roto").is_err());
        assert!(set_cover_script(&root, "../buena", "{}").is_err());

        set_cover_script(&root, "buena", r#"{"lines":[]}"#).unwrap();
        let cover = read(&root).unwrap().remove(0).cover.unwrap();
        fs::remove_dir_all(&root).unwrap();

        assert_eq!(cover.script.as_deref(), Some(r#"{"lines":[]}"#));
    }

    #[test]
    fn carries_tags_and_covers_from_an_old_library() {
        let old = temp_library("vieja");
        let new = temp_library("nueva");
        fs::write(old.join("a.png"), "1").unwrap();
        set_tags(&old, "buena", vec!["x".into()]).unwrap();
        set_cover(&old, "buena", &old.join("a.png")).unwrap();

        carry_metadata(&old, &new, "buena", "buena").unwrap();
        let skill = read(&new).unwrap().remove(0);
        assert_eq!(skill.tags, ["x"]);
        assert!(skill.cover.is_some());
        assert_eq!(key(Path::new("C:\\A\\b\\")), key(Path::new("c:/a/b")));
        fs::remove_dir_all(&old).unwrap();
        fs::remove_dir_all(&new).unwrap();
    }

    #[test]
    fn rejects_paths_outside_the_library() {
        let root = temp_library("rutas");
        for folder in ["..", "../buena", "buena/scripts", "", "no-existe"] {
            assert!(set_tags(&root, folder, vec!["x".into()]).is_err(), "{folder}");
        }
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn reports_a_missing_folder() {
        assert!(read(Path::new("no-existe-easy-agents")).is_err());
    }
}
