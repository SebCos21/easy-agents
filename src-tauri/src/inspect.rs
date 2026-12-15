//! Lee lo que el validador necesita de una skill, un repositorio o un plugin. No ejecuta nada de ellos.

use serde::Serialize;
use serde_json::Value;
use std::{collections::BTreeMap, fs, path::Path};

use crate::claude;
use crate::transfer::{self, Candidate};

const MAX_SCRIPTS: usize = 30;
const MAX_SCRIPT_BYTES: u64 = 200 * 1024;

#[derive(Serialize)]
pub struct Inspected {
    #[serde(flatten)]
    pub skill: Candidate,
    /// Nombre de la carpeta que contiene SKILL.md.
    pub folder: String,
    /// Texto de los scripts, para revisar dependencias.
    pub scripts: BTreeMap<String, String>,
}

#[derive(Serialize)]
pub struct Inspection {
    pub skills: Vec<Inspected>,
    /// Problemas de organización de carpetas.
    pub structure: Vec<String>,
}

fn is_script(file: &str) -> bool {
    let lower = file.to_lowercase();
    [".py", ".sh", ".js", ".mjs", ".ts", ".ps1"]
        .iter()
        .any(|e| lower.ends_with(e))
}

pub fn inspect(path: &Path) -> Result<Inspection, String> {
    if !path.is_dir() {
        return Err("La carpeta no existe".into());
    }
    let skills = transfer::scan(path, Path::new(""))?
        .into_iter()
        .map(|skill| {
            let dir = if skill.relative.is_empty() {
                path.to_path_buf()
            } else {
                path.join(&skill.relative)
            };
            let scripts = skill
                .files
                .iter()
                .filter(|f| is_script(f))
                .take(MAX_SCRIPTS)
                .filter(|f| fs::metadata(dir.join(f)).is_ok_and(|m| m.len() <= MAX_SCRIPT_BYTES))
                .filter_map(|f| Some((f.clone(), fs::read_to_string(dir.join(f)).ok()?)))
                .collect();
            let folder = dir
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            Inspected {
                folder,
                scripts,
                skill,
            }
        })
        .collect();
    Ok(Inspection {
        skills,
        structure: structure(path),
    })
}

/// Errores de ubicación que hacen que Claude Code no vea una skill.
fn structure(root: &Path) -> Vec<String> {
    let mut problems = Vec::new();
    if root.join(".claude-plugin").join("skills").is_dir() {
        problems.push(
            "La carpeta skills/ está dentro de .claude-plugin/. Debe estar en la raíz del plugin."
                .to_string(),
        );
    }
    for label in ["", "skills", ".claude/skills"] {
        let skills = root.join(label);
        let shown = |name: &str| {
            if label.is_empty() {
                name.to_string()
            } else {
                format!("{label}/{name}")
            }
        };
        // Un SKILL.md suelto en la carpeta elegida es una skill; en una carpeta «skills», no.
        if skills.file_name().is_some_and(|n| n == "skills") && skills.join("SKILL.md").is_file() {
            problems.push(format!(
                "{}: está suelto. Cada skill necesita su propia carpeta.",
                shown("SKILL.md")
            ));
        }
        for entry in fs::read_dir(&skills).into_iter().flatten().flatten() {
            if !entry.file_type().is_ok_and(|t| t.is_dir()) {
                continue;
            }
            for file in fs::read_dir(entry.path()).into_iter().flatten().flatten() {
                let name = file.file_name().to_string_lossy().into_owned();
                if name != "SKILL.md" && name.eq_ignore_ascii_case("SKILL.md") {
                    let folder = entry.file_name().to_string_lossy().into_owned();
                    problems.push(format!(
                        "{}: el archivo debe llamarse exactamente SKILL.md.",
                        shown(&format!("{folder}/{name}"))
                    ));
                }
            }
        }
    }
    problems
}

/// Carpetas de las skills personales (`~/.claude/skills`), que ganan a las de un proyecto.
pub fn personal(home: &Path) -> Vec<String> {
    transfer::scan(&home.join(".claude").join("skills"), Path::new(""))
        .unwrap_or_default()
        .into_iter()
        .map(|c| c.relative)
        .collect()
}

/// Pasa una copia de la skill por `claude plugin validate`, que exige la forma `.claude/skills`.
pub fn official(skill: &Path, folder: &str, work: &Path) -> Result<Vec<String>, String> {
    if work.exists() {
        fs::remove_dir_all(work).map_err(|e| e.to_string())?;
    }
    let skills = work.join(".claude").join("skills");
    transfer::copy_skill(skill, &skills, folder, true, &|_| Ok(()))?;
    let output = claude::run(
        &["plugin", "validate", "--strict", "--json", ".claude/skills"],
        "",
        work,
    )?;
    parse_report(&output)
}

/// Igual, con un agente: se copia a `.claude/agents` de una carpeta temporal.
pub fn official_agent(agent: &Path, work: &Path) -> Result<Vec<String>, String> {
    let agents = work.join(".claude").join("agents");
    fs::create_dir_all(&agents).map_err(|e| e.to_string())?;
    let name = agent.file_name().ok_or("Archivo no válido")?;
    fs::copy(agent, agents.join(name)).map_err(|e| e.to_string())?;
    let output = claude::run(&["plugin", "validate", "--strict", "--json", ".claude/agents"], "", work)?;
    parse_report(&output)
}

fn parse_report(output: &str) -> Result<Vec<String>, String> {
    let report: Value = serde_json::from_str(output.trim()).map_err(|_| {
        "Tu versión de Claude Code no tiene el validador (hace falta la 2.1.233 o posterior)"
            .to_string()
    })?;
    let mut messages = Vec::new();
    for item in report["contents"].as_array().into_iter().flatten() {
        for kind in ["errors", "warnings"] {
            for issue in item[kind].as_array().into_iter().flatten() {
                let path = issue["path"].as_str().unwrap_or("");
                let message = issue["message"].as_str().unwrap_or("problema sin descripción");
                messages.push(format!("{path}: {message}"));
            }
        }
    }
    if messages.is_empty() && report["success"].as_bool() != Some(true) {
        messages.push("El validador oficial lo rechazó sin dar detalle".into());
    }
    Ok(messages)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_misplaced_files_and_reads_scripts() {
        let root = std::env::temp_dir().join(format!("easy-agents-i-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for dir in ["skills/buena/scripts", "skills/mala", ".claude-plugin/skills"] {
            fs::create_dir_all(root.join(dir)).unwrap();
        }
        for file in ["skills/buena/SKILL.md", "skills/SKILL.md", "skills/mala/Skill.md"] {
            fs::write(root.join(file), "x").unwrap();
        }
        fs::write(root.join("skills/buena/scripts/a.py"), "import requests").unwrap();

        let found = structure(&root);
        let buena = inspect(&root.join("skills/buena")).unwrap();
        fs::remove_dir_all(&root).unwrap();

        assert_eq!(found.len(), 3, "{found:?}");
        assert_eq!(buena.skills[0].folder, "buena");
        assert_eq!(buena.skills[0].scripts["scripts/a.py"], "import requests");
    }

    #[test]
    fn reads_the_official_report() {
        let report = r#"{"success":false,"contents":[{"errors":[],"warnings":[{"path":"description","message":"No description"}]}]}"#;
        assert_eq!(parse_report(report).unwrap(), ["description: No description"]);
        assert!(parse_report(r#"{"success":true,"contents":[]}"#).unwrap().is_empty());
        assert!(parse_report("error: unknown option").is_err());
    }
}
