//! Carpetas (y carpetas dentro de carpetas) para agrupar skills. Son listas guardadas por la app: no mueven archivos,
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

/// Una carpeta es una ruta de nombres separados por «/»: «Diseño/Emil».
const SEP: char = '/';
const MAX_DEPTH: usize = 6;

fn clean(path: &str) -> Result<String, String> {
    let parts: Vec<&str> = path.split(SEP).map(str::trim).collect();
    let bad = |p: &&str| p.is_empty() || p.chars().count() > MAX_NAME || p.chars().any(|c| c.is_control() || c == '\\');
    if parts.len() > MAX_DEPTH || parts.iter().any(bad) {
        return Err(format!(
            "El nombre de la carpeta debe tener de 1 a {MAX_NAME} caracteres; para una carpeta dentro de otra sepáralas con «/» (hasta {MAX_DEPTH} niveles)"
        ));
    }
    Ok(parts.join("/"))
}

fn find(folders: &Folders, name: &str) -> Option<String> {
    let wanted = name.to_lowercase();
    folders.names.iter().find(|n| n.to_lowercase() == wanted).cloned()
}

/// `path` está dentro de `folder` o es `folder`.
fn under(path: &str, folder: &str) -> bool {
    path == folder || path.strip_prefix(folder).is_some_and(|rest| rest.starts_with(SEP))
}

fn parent_of(path: &str) -> Option<String> {
    path.rsplit_once(SEP).map(|(parent, _)| parent.to_owned())
}

/// Ruta con las carpetas de arriba escritas como ya existen, y esas carpetas de arriba (que se crean si faltan).
fn resolve(folders: &Folders, path: &str) -> (String, Vec<String>) {
    let parts: Vec<&str> = path.split(SEP).collect();
    let (last, above) = parts.split_last().expect("la ruta no está vacía");
    let mut chain = Vec::new();
    let mut current = String::new();
    for part in above {
        let candidate = if current.is_empty() { (*part).to_owned() } else { format!("{current}{SEP}{part}") };
        current = find(folders, &candidate).unwrap_or(candidate);
        chain.push(current.clone());
    }
    let full = if current.is_empty() { (*last).to_owned() } else { format!("{current}{SEP}{last}") };
    (full, chain)
}

fn tidy(folders: &mut Folders) {
    folders.names.sort_by_key(|n| n.to_lowercase());
    folders.names.dedup();
}

/// Crea la carpeta y las de arriba que falten.
pub fn add(root: &Path, name: &str) -> Result<(), String> {
    let name = clean(name)?;
    let mut folders = read(root)?;
    if find(&folders, &name).is_some() {
        return Err(format!("Ya existe la carpeta «{name}»"));
    }
    let (full, chain) = resolve(&folders, &name);
    if find(&folders, &full).is_some() {
        return Err(format!("Ya existe la carpeta «{full}»"));
    }
    for above in chain {
        if find(&folders, &above).is_none() {
            folders.names.push(above);
        }
    }
    folders.names.push(full);
    tidy(&mut folders);
    write(root, &folders)
}

/// Con `to` renombra o mueve la carpeta con todo lo que tiene dentro; con `to` vacío la elimina:
/// sus carpetas y skills pasan a la carpeta de arriba (o quedan sin carpeta).
pub fn rename(root: &Path, from: &str, to: Option<&str>) -> Result<(), String> {
    let mut folders = read(root)?;
    let from = find(&folders, from).ok_or_else(|| format!("No existe la carpeta «{from}»"))?;
    match to.map(clean).transpose()? {
        None => {
            let parent = parent_of(&from);
            folders.names.retain(|n| !under(n, &from));
            folders.items.retain(|_, folder| parent.is_some() || !under(folder, &from));
            for folder in folders.items.values_mut().filter(|f| under(f, &from)) {
                if let Some(parent) = &parent {
                    folder.clone_from(parent);
                }
            }
        }
        Some(to) => {
            let (to, chain) = resolve(&folders, &to);
            if to.to_lowercase().starts_with(&format!("{}{SEP}", from.to_lowercase())) {
                return Err("No se puede meter una carpeta dentro de sí misma".into());
            }
            if find(&folders, &to).is_some_and(|other| other != from) {
                return Err(format!("Ya existe la carpeta «{to}»"));
            }
            let moved = |path: &str| format!("{to}{}", &path[from.len()..]);
            for name in &mut folders.names {
                if under(name, &from) {
                    *name = moved(name);
                }
            }
            for folder in folders.items.values_mut() {
                if under(folder, &from) {
                    *folder = moved(folder);
                }
            }
            for above in chain {
                if find(&folders, &above).is_none() {
                    folders.names.push(above);
                }
            }
        }
    }
    tidy(&mut folders);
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
    fn nests_folders_and_moves_them_with_their_contents() {
        let root = std::env::temp_dir().join(format!("easy-agents-n2-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("uno")).unwrap();
        fs::write(root.join("uno/SKILL.md"), "x").unwrap();

        add(&root, "Diseño/Emil / Base").unwrap();
        assert_eq!(read(&root).unwrap().names, ["Diseño", "Diseño/Emil", "Diseño/Emil/Base"]);
        // Las de arriba se escriben como ya existen.
        add(&root, "diseño/Otra").unwrap();
        assert!(read(&root).unwrap().names.contains(&"Diseño/Otra".to_string()));
        assert!(add(&root, "DISEÑO/otra").is_err());
        assert!(add(&root, "A//B").is_err());
        assert!(add(&root, "a/b/c/d/e/f/g").is_err());

        assign(&root, &["uno".into()], Some("diseño/emil/base")).unwrap();
        // Renombrar una carpeta arrastra lo que tiene dentro.
        rename(&root, "Diseño", Some("Arte")).unwrap();
        let folders = read(&root).unwrap();
        assert_eq!(folders.items["uno"], "Arte/Emil/Base");
        assert!(folders.names.contains(&"Arte/Emil".to_string()) && !folders.names.iter().any(|n| n.starts_with("Diseño")));
        // Mover a otro lugar y a la raíz.
        rename(&root, "Arte/Emil", Some("Arte/Otra/Emil")).unwrap();
        assert_eq!(read(&root).unwrap().items["uno"], "Arte/Otra/Emil/Base");
        rename(&root, "Arte/Otra/Emil", Some("Emil")).unwrap();
        assert_eq!(read(&root).unwrap().items["uno"], "Emil/Base");
        // No se mete en sí misma ni pisa otra.
        assert!(rename(&root, "Emil", Some("Emil/Base/Emil")).is_err());
        assert!(rename(&root, "Emil", Some("Arte")).is_err());
        // Solo cambia mayúsculas.
        rename(&root, "Emil", Some("emil")).unwrap();
        assert_eq!(read(&root).unwrap().items["uno"], "emil/Base");
        // Eliminar: lo de dentro sube a la carpeta de arriba.
        rename(&root, "emil/Base", None).unwrap();
        assert_eq!(read(&root).unwrap().items["uno"], "emil");
        rename(&root, "emil", None).unwrap();
        assert!(!read(&root).unwrap().items.contains_key("uno"));
        fs::remove_dir_all(&root).unwrap();
    }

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
