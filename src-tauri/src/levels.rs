//! Los dos niveles de Claude Code: usuario (`~/.claude`) y proyecto (`<proyecto>/.claude`).

use std::{
    fs,
    path::{Path, PathBuf},
};

/// Carpeta de skills del nivel. Sin `project`, la del usuario.
pub fn skills_dir(home: &Path, project: Option<&Path>) -> Result<PathBuf, String> {
    let base = match project {
        Some(dir) if !dir.is_dir() => return Err(format!("El proyecto ya no existe: {}", dir.display())),
        Some(dir) => dir,
        None => home,
    };
    Ok(base.join(".claude").join("skills"))
}

/// Crea `.claude/skills` si falta, sin volver a crear un proyecto que se borró o movió.
pub fn ensure(skills: &Path) -> Result<(), String> {
    let base = skills.parent().and_then(Path::parent).ok_or("Carpeta no válida")?;
    if !base.is_dir() {
        return Err(format!("La carpeta ya no existe: {}", base.display()));
    }
    fs::create_dir_all(skills).map_err(|e| format!("No se puede crear {}: {e}", skills.display()))
}

/// Nombres de los agentes personalizados de ambos niveles, para elegirlos en una skill.
pub fn agent_names(home: &Path, project: Option<&Path>) -> Vec<String> {
    let mut names = Vec::new();
    for base in std::iter::once(home).chain(project) {
        collect(&base.join(".claude").join("agents"), 0, &mut names);
    }
    names.sort();
    names.dedup();
    names
}

fn collect(dir: &Path, depth: usize, out: &mut Vec<String>) {
    if depth > 4 {
        return;
    }
    for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
        if out.len() >= 200 {
            return;
        }
        let Ok(kind) = entry.file_type() else { continue };
        let path = entry.path();
        if kind.is_dir() {
            collect(&path, depth + 1, out);
        } else if path.extension().is_some_and(|e| e == "md") {
            out.extend(fs::read_to_string(&path).ok().and_then(|text| agent_name(&text)));
        }
    }
}

fn agent_name(text: &str) -> Option<String> {
    let mut lines = text.trim_start_matches('\u{feff}').lines();
    if lines.next()?.trim_end() != "---" {
        return None;
    }
    lines
        .take_while(|l| l.trim_end() != "---")
        .find_map(|l| l.strip_prefix("name:"))
        .map(|name| name.trim().trim_matches(['"', '\'']).to_string())
        .filter(|name| !name.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_levels_and_finds_agents() {
        let root = std::env::temp_dir().join(format!("easy-agents-n-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let (home, project) = (root.join("casa"), root.join("proyecto"));
        fs::create_dir_all(home.join(".claude/agents/calidad")).unwrap();
        fs::create_dir_all(&project).unwrap();
        fs::write(home.join(".claude/agents/calidad/r.md"), "---\nname: \"revisor\"\n---\n").unwrap();
        fs::write(home.join(".claude/agents/nota.md"), "name: no-es-agente").unwrap();

        assert_eq!(agent_names(&home, Some(&project)), ["revisor"]);
        let skills = skills_dir(&home, Some(&project)).unwrap();
        assert!(skills.ends_with("proyecto/.claude/skills"));
        ensure(&skills).unwrap();
        assert!(skills.is_dir());
        assert!(skills_dir(&home, Some(&root.join("no"))).is_err());
        assert!(ensure(&root.join("no/.claude/skills")).is_err());
        assert!(!root.join("no").exists());
        fs::remove_dir_all(&root).unwrap();
    }
}
