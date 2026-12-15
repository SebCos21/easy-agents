//! Carpetas para agrupar skills. Son listas guardadas por la app: no mueven archivos,
//! porque Claude Code no encuentra skills metidas en subcarpetas.

use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, io, path::Path};

use crate::agents::check_file;
use crate::library::{check_folder, meta_dir};

const FILE: &str = "carpetas.json";
const MAX_NAME: usize = 40;

#[derive(Default, Serialize, Deserialize)]
pub struct Folders {
    #[serde(default)]
    pub names: Vec<String>,
    /// Skill y la carpeta donde está. Cada una está en una sola o en ninguna.
    #[serde(default)]
    pub items: BTreeMap<String, String>,
}

pub fn read(root: &Path) -> Result<Folders, String> {
    read_in(&meta_dir(root))
}

/// Un archivo dañado es un error: tratarlo como vacío borraría las carpetas al guardar.
pub(crate) fn read_in(dir: &Path) -> Result<Folders, String> {
    match fs::read(dir.join(FILE)) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| format!("El archivo de carpetas está dañado: {e}")),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Folders::default()),
        Err(e) => Err(format!("No se pueden leer las carpetas: {e}")),
    }
}

fn write(root: &Path, folders: &Folders) -> Result<(), String> {
    let fail = |e: io::Error| format!("No se pueden guardar las carpetas: {e}");
    let dir = meta_dir(root);
    fs::create_dir_all(&dir).map_err(fail)?;
    let temp = dir.join("carpetas.tmp");
    fs::write(&temp, serde_json::to_vec_pretty(folders).map_err(|e| e.to_string())?).map_err(fail)?;
    fs::rename(&temp, dir.join(FILE)).map_err(fail)
}

fn clean(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME || name.chars().any(char::is_control) {
        return Err(format!("El nombre de la carpeta debe tener de 1 a {MAX_NAME} caracteres"));
    }
    Ok(name.to_owned())
}

fn find(folders: &Folders, name: &str) -> Option<String> {
    let wanted = name.to_lowercase();
    folders.names.iter().find(|n| n.to_lowercase() == wanted).cloned()
}

pub fn add(root: &Path, name: &str) -> Result<(), String> {
    let name = clean(name)?;
    let mut folders = read(root)?;
    if find(&folders, &name).is_some() {
        return Err(format!("Ya existe la carpeta «{name}»"));
    }
    folders.names.push(name);
    folders.names.sort_by_key(|n| n.to_lowercase());
    write(root, &folders)
}

/// Con `to` vacío elimina la carpeta; sus skills quedan sin carpeta.
pub fn rename(root: &Path, from: &str, to: Option<&str>) -> Result<(), String> {
    let mut folders = read(root)?;
    let from = find(&folders, from).ok_or_else(|| format!("No existe la carpeta «{from}»"))?;
    let to = to.map(clean).transpose()?;
    if let Some(to) = &to {
        if find(&folders, to).is_some_and(|other| other != from) {
            return Err(format!("Ya existe la carpeta «{to}»"));
        }
    }
    folders.names.retain(|n| *n != from);
    folders.names.extend(to.clone());
    folders.names.sort_by_key(|n| n.to_lowercase());
    folders.items.retain(|_, folder| to.is_some() || *folder != from);
    for folder in folders.items.values_mut().filter(|f| **f == from) {
        folder.clone_from(to.as_ref().unwrap_or(&from));
    }
    write(root, &folders)
}

/// Mueve las skills a la carpeta, o las saca de la que tengan si `name` es `None`.
pub fn assign(root: &Path, skills: &[String], name: Option<&str>) -> Result<(), String> {
    let mut folders = read(root)?;
    let target = match name {
        Some(name) => Some(find(&folders, name).ok_or_else(|| format!("No existe la carpeta «{name}»"))?),
        None => None,
    };
    for skill in skills {
        // Es una skill (carpeta) o un agente (archivo).
        if check_folder(root, skill).is_err() {
            check_file(root, skill)?;
        }
        match &target {
            Some(target) => folders.items.insert(skill.clone(), target.clone()),
            None => folders.items.remove(skill),
        };
    }
    write(root, &folders)
}

/// Sigue a la skill cuando cambia de nombre o se elimina.
pub(crate) fn follow(root: &Path, from: &str, to: Option<&str>) -> Result<(), String> {
    let mut folders = read(root)?;
    if let Some(folder) = folders.items.remove(from) {
        if let Some(to) = to {
            folders.items.insert(to.to_owned(), folder);
        }
        write(root, &folders)?;
    }
    Ok(())
}

/// Al importar, recrea la carpeta que la skill traía.
pub(crate) fn carry(old: &Path, root: &Path, from: &str, to: &str) -> Result<(), String> {
    let Some(name) = read_in(old)?.items.remove(from) else { return Ok(()) };
    let name = clean(&name)?;
    if find(&read(root)?, &name).is_none() {
        add(root, &name)?;
    }
    assign(root, &[to.to_owned()], Some(&name))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_folders_in_step_with_skills() {
        let root = std::env::temp_dir().join(format!("easy-agents-c-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("uno")).unwrap();
        fs::write(root.join("uno/SKILL.md"), "x").unwrap();

        add(&root, " Estudio ").unwrap();
        assert!(add(&root, "estudio").is_err());
        assert!(add(&root, "  ").is_err());
        assign(&root, &["uno".into()], Some("estudio")).unwrap();
        assert!(assign(&root, &["no".into()], Some("Estudio")).is_err());
        rename(&root, "Estudio", Some("Clases")).unwrap();
        follow(&root, "uno", Some("dos")).unwrap();
        assert_eq!(read(&root).unwrap().items["dos"], "Clases");
        rename(&root, "Clases", None).unwrap();
        let folders = read(&root).unwrap();
        assert!(folders.names.is_empty() && folders.items.is_empty());
        fs::remove_dir_all(&root).unwrap();
    }
}
