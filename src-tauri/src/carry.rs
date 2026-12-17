//! Copiar o cortar skills o agentes, con sus carpetas, a otra carpeta o a otro nivel
//! (biblioteca, usuario o un proyecto).

use serde::Deserialize;
use std::{collections::BTreeSet, fs, path::Path};

use crate::{agents, edit, folders, levels, library, to_recycle_bin, transfer};

#[derive(Deserialize)]
pub struct Entry {
    /// Carpeta de la skill, o archivo del agente, en el origen.
    pub name: String,
    /// Carpeta de la app donde queda en el destino.
    pub folder: Option<String>,
}

#[derive(Clone, Copy)]
pub enum Kind {
    Skills,
    Agents,
}

impl Kind {
    pub fn parse(text: &str) -> Result<Self, String> {
        match text {
            "skills" => Ok(Self::Skills),
            "agents" => Ok(Self::Agents),
            _ => Err("Tipo no válido".into()),
        }
    }
}

fn same_dir(a: &Path, b: &Path) -> bool {
    matches!((a.canonicalize(), b.canonicalize()), (Ok(a), Ok(b)) if a == b)
}

fn file_name(path: &Path) -> Result<String, String> {
    path.file_name().and_then(|n| n.to_str()).map(str::to_owned).ok_or_else(|| "Nombre de archivo no válido".into())
}

/// Nombre libre en el destino para una copia dentro de la misma carpeta: «x-copia», «x-copia-2»…
fn free_name(kind: Kind, target: &Path, name: &str, used: &BTreeSet<String>) -> String {
    let (stem, ext) = match kind {
        Kind::Skills => (name, ""),
        Kind::Agents => (name.strip_suffix(".md").unwrap_or(name), ".md"),
    };
    (1..)
        .map(|n| if n == 1 { format!("{stem}-copia{ext}") } else { format!("{stem}-copia-{n}{ext}") })
        .find(|candidate| !target.join(candidate).exists() && !used.contains(candidate))
        .expect("siempre hay un nombre libre")
}

/// Crea la carpeta en el destino si falta.
fn ensure_folder(target: &Path, name: &str) -> Result<(), String> {
    match folders::add(target, name) {
        Err(e) if !e.starts_with("Ya existe") => Err(e),
        _ => Ok(()),
    }
}

/// Lleva etiquetas y portada de una skill copiada.
fn copy_metadata(source: &Path, target: &Path, from: &str, to: &str) -> Result<(), String> {
    if let Some(list) = library::read_tags(source)?.remove(from) {
        library::set_tags(target, to, list)?;
    }
    if let Some(cover) = library::cover_files(source, from).into_iter().next() {
        let ext = library::extension(&cover).ok_or("Portada no válida")?;
        let dir = library::covers_dir(target);
        let fail = |e: std::io::Error| format!("No se puede copiar la portada: {e}");
        fs::create_dir_all(&dir).map_err(fail)?;
        fs::copy(&cover, dir.join(format!("{to}.{ext}"))).map_err(fail)?;
    }
    Ok(())
}

/// Copia o corta las entradas de `source` a `target` y devuelve cómo quedaron llamadas allí.
/// Cortar dentro del mismo nivel solo cambia de carpeta; copiar dentro del mismo nivel crea «x-copia».
pub fn run(
    kind: Kind,
    source: &Path,
    target: &Path,
    entries: &[Entry],
    new_folders: &[String],
    cut: bool,
    overwrite: bool,
) -> Result<Vec<String>, String> {
    levels::ensure(target)?;
    let same = same_dir(source, target);

    let mut planned = Vec::new();
    let mut used = BTreeSet::new();
    for entry in entries {
        let from = match kind {
            Kind::Skills => {
                library::check_folder(source, &entry.name)?;
                source.join(&entry.name)
            }
            Kind::Agents => agents::check_file(source, &entry.name)?,
        };
        let name = if same && !cut {
            free_name(kind, target, &file_name(&from)?, &used)
        } else {
            file_name(&from)?
        };
        used.insert(name.clone());
        planned.push((entry, from, name));
    }

    if !same && !overwrite {
        let clashes: Vec<&str> = planned.iter().filter(|(_, _, n)| target.join(n).exists()).map(|(_, _, n)| n.as_str()).collect();
        if !clashes.is_empty() {
            return Err(format!("Ya existen en el destino: {}", clashes.join(", ")));
        }
    }

    for name in new_folders {
        ensure_folder(target, name)?;
    }
    for (entry, from, name) in &planned {
        if !(same && cut) {
            match kind {
                Kind::Skills => {
                    transfer::copy_skill(from, target, name, overwrite, &to_recycle_bin)?;
                    copy_metadata(source, target, &entry.name, name)?;
                }
                Kind::Agents => {
                    agents::copy(from, target, name, overwrite, &to_recycle_bin)?;
                }
            }
        }
        let folder = match &entry.folder {
            Some(folder) => {
                ensure_folder(target, folder)?;
                Some(folder.as_str())
            }
            None => None,
        };
        let key = match (kind, same && cut) {
            (_, true) => entry.name.as_str(),
            _ => name.as_str(),
        };
        folders::assign(target, &[key.to_owned()], folder)?;
    }

    if cut && !same {
        for (entry, from, _) in &planned {
            match kind {
                Kind::Skills => edit::delete(source, &entry.name, &to_recycle_bin)?,
                Kind::Agents => {
                    to_recycle_bin(from)?;
                    folders::follow(source, &entry.name, None)?;
                }
            }
        }
    }
    Ok(planned.into_iter().map(|(_, _, name)| name).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn skill(root: &Path, name: &str) {
        fs::create_dir_all(root.join(name)).unwrap();
        fs::write(root.join(name).join("SKILL.md"), format!("---\nname: {name}\ndescription: d\n---\nx\n")).unwrap();
    }

    #[test]
    fn copies_and_cuts_between_levels_and_inside_one() {
        let base = std::env::temp_dir().join(format!("easy-agents-carry-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let (from, to) = (base.join("a/.claude/skills"), base.join("b/.claude/skills"));
        fs::create_dir_all(&from).unwrap();
        fs::create_dir_all(base.join("b/.claude")).unwrap();
        skill(&from, "uno");
        skill(&from, "dos");
        folders::add(&from, "Diseño/Emil").unwrap();
        folders::assign(&from, &["uno".into(), "dos".into()], Some("Diseño/Emil")).unwrap();
        library::set_tags(&from, "uno", vec!["web".into()]).unwrap();
        let entries = |folder: &str| {
            ["uno", "dos"].map(|n| Entry { name: n.into(), folder: Some(folder.into()) }).to_vec_entries()
        };

        // Copiar a otro nivel: queda en los dos, con carpeta y etiquetas.
        run(Kind::Skills, &from, &to, &entries("Emil"), &["Emil".into()], false, false).unwrap();
        assert!(from.join("uno").is_dir() && to.join("uno").is_dir());
        assert_eq!(folders::read(&to).unwrap().items["uno"], "Emil");
        assert_eq!(library::read_tags(&to).unwrap()["uno"], ["web"]);
        // Ya existe: avisa y no pisa; con permiso, reemplaza.
        let err = run(Kind::Skills, &from, &to, &entries("Emil"), &[], false, false).unwrap_err();
        assert!(err.starts_with("Ya existen en el destino"), "{err}");
        run(Kind::Skills, &from, &to, &entries("Emil"), &[], false, true).unwrap();

        // Copiar dentro del mismo nivel: copia con otro nombre.
        let names = run(Kind::Skills, &from, &from, &entries("Diseño"), &[], false, false).unwrap();
        assert_eq!(names, ["uno-copia", "dos-copia"]);
        assert_eq!(folders::read(&from).unwrap().items["uno-copia"], "Diseño");
        // Cortar dentro del mismo nivel: solo cambia de carpeta.
        run(Kind::Skills, &from, &from, &entries("Diseño"), &[], true, false).unwrap();
        assert_eq!(folders::read(&from).unwrap().items["uno"], "Diseño");
        assert!(from.join("uno").is_dir());

        // Cortar a otro nivel: se va del origen.
        fs::remove_dir_all(to.join("dos")).unwrap();
        let cut = [Entry { name: "dos".into(), folder: None }];
        run(Kind::Skills, &from, &to, &cut, &[], true, false).unwrap();
        assert!(!from.join("dos").exists() && to.join("dos").is_dir());
        assert!(!folders::read(&from).unwrap().items.contains_key("dos"));
        assert!(!folders::read(&to).unwrap().items.contains_key("dos"));
        fs::remove_dir_all(&base).unwrap();
    }

    trait ToVec {
        fn to_vec_entries(self) -> Vec<Entry>;
    }
    impl ToVec for [Entry; 2] {
        fn to_vec_entries(self) -> Vec<Entry> {
            self.into_iter().collect()
        }
    }

    #[test]
    fn copies_agents_with_their_folder() {
        let base = std::env::temp_dir().join(format!("easy-agents-carry-ag-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let (from, to) = (base.join("a/.claude/agents"), base.join("b/.claude/agents"));
        fs::create_dir_all(&from).unwrap();
        fs::create_dir_all(base.join("b/.claude")).unwrap();
        fs::write(from.join("rev.md"), "---\nname: rev\ndescription: d\n---\nx\n").unwrap();
        let entry = [Entry { name: "rev.md".into(), folder: Some("Equipo".into()) }];
        run(Kind::Agents, &from, &to, &entry, &[], true, false).unwrap();
        assert!(!from.join("rev.md").exists() && to.join("rev.md").is_file());
        assert_eq!(folders::read(&to).unwrap().items["rev.md"], "Equipo");
        let names = run(Kind::Agents, &to, &to, &entry, &[], false, false).unwrap();
        assert_eq!(names, ["rev-copia.md"]);
        fs::remove_dir_all(&base).unwrap();
    }
}
