//! Crear, editar y eliminar skills de la biblioteca y sus archivos de apoyo.

use std::{
    fs,
    io::{self, Write},
    path::{Component, Path, PathBuf},
};

use crate::library::{check_folder, move_metadata};
use crate::transfer::{check_name, Discard};

const MAX_TEXT: usize = 1024 * 1024;
const SUPPORT_DIRS: [&str; 3] = ["scripts", "references", "assets"];

fn fail(e: io::Error) -> String {
    format!("No se puede guardar: {e}")
}

/// Escribe en un temporal y lo renombra: un fallo no deja el archivo a medias.
fn write_atomic(path: &Path, content: &str) -> Result<(), String> {
    let mut temp = path.as_os_str().to_owned();
    temp.push(".tmp");
    let temp = PathBuf::from(temp);
    fs::write(&temp, content).map_err(fail)?;
    fs::rename(&temp, path).map_err(|e| {
        let _ = fs::remove_file(&temp);
        fail(e)
    })
}

pub fn create(root: &Path, name: &str, content: &str) -> Result<(), String> {
    check_name(name)?;
    if !root.is_dir() {
        return Err("La biblioteca no existe".into());
    }
    let dir = root.join(name);
    fs::create_dir(&dir).map_err(|e| match e.kind() {
        io::ErrorKind::AlreadyExists => format!("Ya existe una carpeta «{name}»"),
        _ => fail(e),
    })?;
    write_atomic(&dir.join("SKILL.md"), content).inspect_err(|_| {
        let _ = fs::remove_dir(&dir);
    })
}

/// `expected` es el contenido que se abrió: evita pisar cambios hechos fuera de la app.
pub fn save(root: &Path, folder: &str, content: &str, expected: &str, name: &str) -> Result<(), String> {
    check_folder(root, folder)?;
    let file = root.join(folder).join("SKILL.md");
    let current = fs::read_to_string(&file)
        .map_err(|e| format!("No se puede leer SKILL.md como texto UTF-8: {e}"))?;
    if current != expected {
        return Err("SKILL.md cambió fuera de la app. Vuelve a abrir el editor.".into());
    }
    let renaming = name != folder;
    if renaming {
        check_name(name)?;
        // En Windows, cambiar solo mayúsculas es la misma carpeta.
        if root.join(name).exists() && !name.eq_ignore_ascii_case(folder) {
            return Err(format!("Ya existe una carpeta «{name}»"));
        }
    }
    write_atomic(&file, content)?;
    if renaming {
        if let Err(e) = fs::rename(root.join(folder), root.join(name)) {
            write_atomic(&file, expected)?;
            return Err(format!("No se puede renombrar la carpeta. ¿Está abierta en otro programa? {e}"));
        }
        move_metadata(root, folder, Some(name), &|_| Ok(()))?;
    }
    Ok(())
}

pub fn delete(root: &Path, folder: &str, discard: Discard) -> Result<(), String> {
    check_folder(root, folder)?;
    discard(&root.join(folder))?;
    move_metadata(root, folder, None, discard)
}

/// Ruta de un archivo de apoyo. Nunca SKILL.md ni nada fuera de la carpeta de la skill.
fn support_file(root: &Path, folder: &str, relative: &str) -> Result<PathBuf, String> {
    check_folder(root, folder)?;
    let parts: Vec<_> = Path::new(relative).components().collect();
    if parts.is_empty()
        || !parts.iter().all(|c| matches!(c, Component::Normal(_)))
        || relative.eq_ignore_ascii_case("SKILL.md")
    {
        return Err(format!("Ruta no válida: {relative}"));
    }
    let base = root.join(folder);
    let path = base.join(relative);
    // Un enlace dentro de la skill no puede llevar fuera de ella.
    let real_base = base.canonicalize().map_err(fail)?;
    let mut existing: &Path = &path;
    while !existing.exists() && !existing.is_symlink() {
        existing = existing.parent().ok_or("Ruta no válida")?;
    }
    if existing.is_symlink() || !existing.canonicalize().map_err(fail)?.starts_with(real_base) {
        return Err(format!("Ruta no válida: {relative}"));
    }
    Ok(path)
}

pub fn read_file(root: &Path, folder: &str, relative: &str) -> Result<String, String> {
    let path = support_file(root, folder, relative)?;
    if fs::metadata(&path).map_err(|e| e.to_string())?.len() > MAX_TEXT as u64 {
        return Err("El archivo pesa más de 1 MB".into());
    }
    fs::read_to_string(&path).map_err(|_| "No es un archivo de texto UTF-8".into())
}

fn new_support_path(root: &Path, folder: &str, dir: &str, name: &str) -> Result<PathBuf, String> {
    if !SUPPORT_DIRS.contains(&dir) {
        return Err("La carpeta debe ser scripts, references o assets".into());
    }
    check_name(name)?;
    let path = support_file(root, folder, &format!("{dir}/{name}"))?;
    if path.exists() {
        return Err(format!("Ya existe {dir}/{name}"));
    }
    fs::create_dir_all(root.join(folder).join(dir)).map_err(fail)?;
    Ok(path)
}

pub fn new_file(root: &Path, folder: &str, dir: &str, name: &str) -> Result<(), String> {
    let path = new_support_path(root, folder, dir, name)?;
    fs::File::create_new(path)
        .and_then(|mut f| f.flush())
        .map_err(fail)
}

pub fn add_file(root: &Path, folder: &str, dir: &str, source: &Path) -> Result<(), String> {
    let name = source
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("Archivo no válido")?;
    let path = new_support_path(root, folder, dir, name)?;
    fs::copy(source, path).map(|_| ()).map_err(fail)
}

pub fn write_file(root: &Path, folder: &str, relative: &str, content: &str) -> Result<(), String> {
    let path = support_file(root, folder, relative)?;
    if content.len() > MAX_TEXT {
        return Err("El archivo pesa más de 1 MB".into());
    }
    write_atomic(&path, content)
}

pub fn delete_file(root: &Path, folder: &str, relative: &str, discard: Discard) -> Result<(), String> {
    let path = support_file(root, folder, relative)?;
    if !path.is_file() {
        return Err(format!("No existe {relative}"));
    }
    discard(&path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::{read, set_tags};

    fn temp(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("easy-agents-e-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        root
    }

    fn delete_for_test(path: &Path) -> Result<(), String> {
        if path.is_dir() { fs::remove_dir_all(path) } else { fs::remove_file(path) }.map_err(fail)
    }

    #[test]
    fn creates_renames_and_deletes_keeping_tags() {
        let root = temp("ciclo");
        create(&root, "uno", "v1").unwrap();
        assert!(create(&root, "uno", "otro").is_err());
        assert!(create(&root, "../fuera", "x").is_err());
        set_tags(&root, "uno", vec!["mía".into()]).unwrap();

        save(&root, "uno", "v2", "v1", "dos").unwrap();
        let skills = read(&root).unwrap();
        assert_eq!((skills[0].folder.as_str(), skills[0].content.as_str()), ("dos", "v2"));
        assert_eq!(skills[0].tags, ["mía"]);
        assert!(!root.join("uno").exists());

        delete(&root, "dos", &delete_for_test).unwrap();
        create(&root, "dos", "nueva").unwrap();
        assert!(read(&root).unwrap()[0].tags.is_empty());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn does_not_overwrite_outside_changes_or_other_skills() {
        let root = temp("pisar");
        create(&root, "uno", "v1").unwrap();
        create(&root, "dos", "otra").unwrap();
        assert!(save(&root, "uno", "v2", "lo que creía", "uno").is_err());
        assert!(save(&root, "uno", "v2", "v1", "dos").is_err());
        assert_eq!(fs::read_to_string(root.join("uno/SKILL.md")).unwrap(), "v1");
        assert_eq!(fs::read_to_string(root.join("dos/SKILL.md")).unwrap(), "otra");
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn manages_support_files_inside_the_skill_only() {
        let root = temp("archivos");
        create(&root, "uno", "v1").unwrap();
        new_file(&root, "uno", "scripts", "a.py").unwrap();
        write_file(&root, "uno", "scripts/a.py", "print(1)").unwrap();
        assert_eq!(read_file(&root, "uno", "scripts/a.py").unwrap(), "print(1)");
        assert!(new_file(&root, "uno", "scripts", "a.py").is_err());
        assert!(new_file(&root, "uno", "otra", "a.py").is_err());
        assert!(new_file(&root, "uno", "scripts", "../b").is_err());
        for bad in ["SKILL.md", "skill.md", "../uno/SKILL.md", ""] {
            assert!(write_file(&root, "uno", bad, "x").is_err(), "{bad}");
        }
        delete_file(&root, "uno", "scripts/a.py", &delete_for_test).unwrap();
        assert!(!root.join("uno/scripts/a.py").exists());
        fs::remove_dir_all(&root).unwrap();
    }
}
