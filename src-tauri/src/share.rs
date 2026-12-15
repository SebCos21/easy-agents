//! Compartir: un `.zip` con las skills o agentes elegidos, sus carpetas, etiquetas y portadas.
//! Lo recibido es un dato: se descomprime en la caché de la app y nada se ejecuta.

use std::{
    collections::BTreeMap,
    fs,
    io::{self, Read, Write},
    path::Path,
};

use crate::agents;
use crate::folders::{self, Folders};
use crate::library::{self, check_folder, list_files, APP_DIR};

const MAX_ENTRIES: usize = 5000;
const MAX_TOTAL: u64 = 200 * 1024 * 1024;

/// Entradas `(ruta en el .zip, contenido)` que se escriben de una vez.
type Entries = Vec<(String, Vec<u8>)>;

fn check_destination(root: &Path, destination: &Path) -> Result<(), String> {
    let fail = |e: io::Error| format!("No se puede compartir: {e}");
    let parent = destination.parent().ok_or("Destino no válido")?;
    if parent.canonicalize().map_err(fail)?.starts_with(root.canonicalize().map_err(fail)?) {
        return Err("Guarda el .zip fuera de la carpeta que compartes".into());
    }
    Ok(())
}

/// Carpetas de lo elegido, para que quien lo reciba las tenga.
fn folders_of(root: &Path, chosen: &[String]) -> Result<Vec<u8>, String> {
    let all = folders::read(root)?;
    let mut shared = Folders::default();
    for item in chosen {
        if let Some(name) = all.items.get(item) {
            if !shared.names.contains(name) {
                shared.names.push(name.clone());
            }
            shared.items.insert(item.clone(), name.clone());
        }
    }
    serde_json::to_vec(&shared).map_err(|e| e.to_string())
}

fn read(path: &Path) -> Result<Vec<u8>, String> {
    fs::read(path).map_err(|e| format!("No se puede compartir: {e}"))
}

fn write_zip(destination: &Path, entries: &Entries) -> Result<(), String> {
    let fail = |e: io::Error| format!("No se puede compartir: {e}");
    let temp = destination.with_extension("zip.tmp");
    let write = || -> Result<(), String> {
        let mut zip = zip::ZipWriter::new(fs::File::create(&temp).map_err(fail)?);
        let options = zip::write::SimpleFileOptions::default();
        for (name, bytes) in entries {
            zip.start_file(name.as_str(), options).map_err(|e| e.to_string())?;
            zip.write_all(bytes).map_err(fail)?;
        }
        zip.finish().map_err(|e| e.to_string())?;
        fs::rename(&temp, destination).map_err(fail)
    };
    write().inspect_err(|_| {
        let _ = fs::remove_file(&temp);
    })
}

pub fn create(root: &Path, skills: &[String], destination: &Path) -> Result<(), String> {
    if skills.is_empty() {
        return Err("No hay skills para compartir".into());
    }
    check_destination(root, destination)?;
    let all_tags = library::read_tags(root)?;
    let mut tags = BTreeMap::new();
    let mut entries = Entries::new();
    for skill in skills {
        check_folder(root, skill)?;
        let dir = root.join(skill);
        let mut files = Vec::new();
        list_files(&dir, "", &mut files);
        for file in files {
            entries.push((format!("{skill}/{file}"), read(&dir.join(&file))?));
        }
        if let Some(cover) = library::cover_files(root, skill).first() {
            if let Some(ext) = library::extension(cover) {
                entries.push((format!("{APP_DIR}/portadas/{skill}.{ext}"), read(cover)?));
            }
        }
        if let Some(list) = all_tags.get(skill) {
            tags.insert(skill.clone(), list.clone());
        }
    }
    entries.push((format!("{APP_DIR}/etiquetas.json"), serde_json::to_vec(&tags).map_err(|e| e.to_string())?));
    entries.push((format!("{APP_DIR}/carpetas.json"), folders_of(root, skills)?));
    write_zip(destination, &entries)
}

/// Los agentes van en `agents/` y sus carpetas en `.easy-agents/agentes/`.
pub fn create_agents(root: &Path, files: &[String], destination: &Path) -> Result<(), String> {
    if files.is_empty() {
        return Err("No hay agentes para compartir".into());
    }
    check_destination(root, destination)?;
    let mut entries = Entries::new();
    for file in files {
        let path = agents::check_file(root, file)?;
        entries.push((format!("agents/{file}"), read(&path)?));
    }
    entries.push((format!("{APP_DIR}/agentes/carpetas.json"), folders_of(root, files)?));
    write_zip(destination, &entries)
}

/// Descomprime en `into`, que no debe existir. Ninguna entrada puede escribir fuera.
pub fn extract(source: &Path, into: &Path) -> Result<(), String> {
    let fail = |e: io::Error| format!("No se puede abrir el .zip: {e}");
    let file = fs::File::open(source).map_err(fail)?;
    let mut zip = zip::ZipArchive::new(file).map_err(|e| format!("No es un .zip válido: {e}"))?;
    if zip.len() > MAX_ENTRIES {
        return Err("El .zip tiene demasiados archivos".into());
    }
    fs::create_dir_all(into).map_err(fail)?;
    let mut left = MAX_TOTAL;
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index).map_err(|e| format!("No se puede leer el .zip: {e}"))?;
        // `:` abriría un flujo alterno de Windows; `enclosed_name` rechaza `..` y rutas absolutas.
        // Se mira el nombre crudo: `enclosed_name` puede quitar un prefijo como `a:` en silencio.
        let inside = entry
            .enclosed_name()
            .filter(|_| !entry.name_raw().contains(&b':') && !entry.is_symlink());
        let Some(path) = inside else {
            return Err("El .zip trae una ruta no permitida".into());
        };
        let target = into.join(path);
        if entry.is_dir() {
            fs::create_dir_all(&target).map_err(fail)?;
            continue;
        }
        fs::create_dir_all(target.parent().ok_or("Ruta no válida")?).map_err(fail)?;
        let mut out = fs::File::create(&target).map_err(fail)?;
        // El tamaño declarado puede mentir: se cuenta lo que de verdad sale.
        let written = io::copy(&mut (&mut entry).take(left + 1), &mut out).map_err(fail)?;
        left = left.checked_sub(written).ok_or("El .zip ocupa más de 200 MB descomprimido")?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn temp(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("easy-agents-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        root
    }

    #[test]
    fn shares_only_the_chosen_skills_with_their_data() {
        let (from, out, to) = (temp("s-de"), temp("s-zip"), temp("s-a"));
        for skill in ["uno", "dos"] {
            fs::create_dir_all(from.join(skill)).unwrap();
            fs::write(from.join(skill).join("SKILL.md"), skill).unwrap();
            library::set_tags(&from, skill, vec!["x".into()]).unwrap();
        }
        folders::add(&from, "Estudio").unwrap();
        folders::assign(&from, &["uno".into()], Some("Estudio")).unwrap();
        let zip = out.join("p.zip");
        create(&from, &["uno".into()], &zip).unwrap();
        assert!(create(&from, &["uno".into()], &from.join("p.zip")).is_err());

        let open = out.join("abierto");
        extract(&zip, &open).unwrap();
        assert!(open.join("uno/SKILL.md").is_file());
        assert!(!open.join("dos").exists());

        fs::create_dir_all(to.join("uno")).unwrap();
        fs::write(to.join("uno/SKILL.md"), "uno").unwrap();
        library::carry_metadata(&open, &to, "uno", "uno").unwrap();
        assert_eq!(folders::read(&to).unwrap().items["uno"], "Estudio");
        assert_eq!(library::read(&to).unwrap()[0].tags, ["x"]);
        for dir in [from, out, to] {
            fs::remove_dir_all(dir).unwrap();
        }
    }

    #[test]
    fn rejects_entries_that_leave_the_folder() {
        let root = temp("s-malo");
        for name in ["../fuera.txt", "a:b"] {
            let path = root.join("malo.zip");
            let mut zip = zip::ZipWriter::new(fs::File::create(&path).unwrap());
            zip.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(b"x").unwrap();
            zip.finish().unwrap();
            assert!(extract(&path, &root.join("dentro")).is_err(), "{name}");
        }
        assert!(!root.join("fuera.txt").exists());
        fs::remove_dir_all(&root).unwrap();
    }
}
