mod claude;
mod edit;
mod inspect;
mod levels;
mod library;
mod transfer;

use std::time::{SystemTime, UNIX_EPOCH};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(serde::Serialize)]
struct Scan {
    /// Carpeta leída: la elegida o la descarga temporal del repositorio.
    root: String,
    found: Vec<transfer::Candidate>,
}

/// Carpeta personal. `EASY_AGENTS_HOME` permite probar sin tocar la real.
fn user_home(app: &AppHandle) -> Result<PathBuf, String> {
    match std::env::var_os("EASY_AGENTS_HOME") {
        Some(dir) => Ok(PathBuf::from(dir)),
        None => app.path().home_dir().map_err(|e| e.to_string()),
    }
}

#[tauri::command]
fn level_dir(app: AppHandle, project: Option<String>) -> Result<String, String> {
    let dir = levels::skills_dir(&user_home(&app)?, project.as_deref().map(Path::new))?;
    Ok(dir.to_string_lossy().into_owned())
}

#[tauri::command]
fn agent_names(app: AppHandle, project: Option<String>) -> Result<Vec<String>, String> {
    Ok(levels::agent_names(&user_home(&app)?, project.as_deref().map(Path::new)))
}

fn to_recycle_bin(path: &Path) -> Result<(), String> {
    trash::delete(path).map_err(|e| format!("No se pudo enviar a la papelera: {e}"))
}

/// Las tareas lentas van en otro hilo para no congelar la ventana.
async fn background<T: Send + 'static>(
    task: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn scan_source(app: AppHandle, library: String, source: String) -> Result<Scan, String> {
    let download = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("descarga");
    background(move || {
        let root = if source.contains("://") {
            transfer::check_url(&source)?;
            // Solo se borra la descarga anterior, dentro de la caché de la app.
            if download.exists() {
                remove_download(&download)?;
            }
            transfer::clone(&source, &download)?;
            download
        } else {
            PathBuf::from(source)
        };
        let found = transfer::scan(&root, Path::new(&library))?;
        Ok(Scan { root: root.to_string_lossy().into_owned(), found })
    })
    .await
}

/// Git marca sus objetos como solo lectura y Windows no deja borrarlos así.
fn remove_download(dir: &Path) -> Result<(), String> {
    fn writable(dir: &Path) {
        for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            if entry.file_type().is_ok_and(|t| t.is_dir()) {
                writable(&entry.path());
            } else if let Ok(meta) = entry.metadata() {
                let mut permissions = meta.permissions();
                permissions.set_readonly(false);
                let _ = std::fs::set_permissions(entry.path(), permissions);
            }
        }
    }
    writable(dir);
    std::fs::remove_dir_all(dir).map_err(|e| format!("No se puede limpiar la descarga anterior: {e}"))
}

#[derive(serde::Deserialize)]
struct Item {
    relative: String,
    name: String,
}

#[tauri::command]
async fn import_skills(library: String, root: String, items: Vec<Item>, overwrite: bool) -> Result<(), String> {
    background(move || {
        let items: Vec<(String, String)> = items.into_iter().map(|i| (i.relative, i.name)).collect();
        let (root, library) = (Path::new(&root), Path::new(&library));
        levels::ensure(library)?;
        transfer::import(root, library, &items, overwrite, &to_recycle_bin)?;
        for (relative, name) in &items {
            // La skill es una subcarpeta directa del origen, o el origen mismo.
            let source = if relative.is_empty() { root.parent() } else { Some(root) };
            let from = if relative.is_empty() { root.file_name().and_then(|n| n.to_str()) } else { Some(relative.as_str()) };
            if let (Some(source), Some(from)) = (source, from) {
                if !from.contains('/') {
                    library::carry_metadata(source, library, from, name)
                        .map_err(|e| format!("Importadas, pero sin etiquetas ni portadas: {e}"))?;
                }
            }
        }
        Ok(())
    })
    .await
}

#[tauri::command]
fn repo_has_skill(repo: String, folder: String) -> Result<bool, String> {
    Ok(transfer::repo_skills(Path::new(&repo))?.join(folder).exists())
}

#[tauri::command]
async fn copy_to_repo(library: String, folder: String, repo: String, overwrite: bool) -> Result<String, String> {
    background(move || {
        library::check_folder(Path::new(&library), &folder)?;
        let parent = transfer::repo_skills(Path::new(&repo))?;
        let source = Path::new(&library).join(&folder);
        transfer::copy_skill(&source, &parent, &folder, overwrite, &to_recycle_bin)
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
}

#[tauri::command]
async fn export_skill(library: String, folder: String, destination: String) -> Result<(), String> {
    background(move || {
        library::check_folder(Path::new(&library), &folder)?;
        transfer::export_zip(&Path::new(&library).join(&folder), &folder, Path::new(&destination))
    })
    .await
}

#[tauri::command]
fn list_skills(app: AppHandle, library: String) -> Result<Vec<library::RawSkill>, String> {
    // Un nivel sin skills todavía no tiene carpeta.
    if !Path::new(&library).exists() {
        return Ok(Vec::new());
    }
    let skills = library::read(Path::new(&library))?;
    // La ventana solo puede abrir los archivos de portada, uno por uno.
    for cover in skills.iter().filter_map(|s| s.cover.as_ref()) {
        app.asset_protocol_scope()
            .allow_file(&cover.path)
            .map_err(|e| e.to_string())?;
    }
    Ok(skills)
}

#[tauri::command]
fn set_tags(library: String, folder: String, tags: Vec<String>) -> Result<(), String> {
    library::set_tags(Path::new(&library), &folder, tags)
}

#[tauri::command]
fn set_cover(library: String, folder: String, source: String) -> Result<(), String> {
    library::set_cover(Path::new(&library), &folder, Path::new(&source))
}

#[tauri::command]
fn set_cover_script(library: String, folder: String, script: String) -> Result<(), String> {
    library::set_cover_script(Path::new(&library), &folder, &script)
}

#[tauri::command]
fn remove_cover(library: String, folder: String) -> Result<(), String> {
    library::remove_cover(Path::new(&library), &folder)
}

#[tauri::command]
fn create_skill(library: String, name: String, content: String) -> Result<(), String> {
    levels::ensure(Path::new(&library))?;
    edit::create(Path::new(&library), &name, &content)
}

#[tauri::command]
fn save_skill(library: String, folder: String, content: String, expected: String, name: String) -> Result<(), String> {
    edit::save(Path::new(&library), &folder, &content, &expected, &name)
}

#[tauri::command]
async fn delete_skill(library: String, folder: String) -> Result<(), String> {
    background(move || edit::delete(Path::new(&library), &folder, &to_recycle_bin)).await
}

#[tauri::command]
fn read_skill_file(library: String, folder: String, relative: String) -> Result<String, String> {
    edit::read_file(Path::new(&library), &folder, &relative)
}

#[tauri::command]
fn write_skill_file(library: String, folder: String, relative: String, content: String) -> Result<(), String> {
    edit::write_file(Path::new(&library), &folder, &relative, &content)
}

#[tauri::command]
fn new_skill_file(library: String, folder: String, dir: String, name: String) -> Result<(), String> {
    edit::new_file(Path::new(&library), &folder, &dir, &name)
}

#[tauri::command]
async fn add_skill_file(library: String, folder: String, dir: String, source: String) -> Result<(), String> {
    background(move || edit::add_file(Path::new(&library), &folder, &dir, Path::new(&source))).await
}

#[tauri::command]
async fn delete_skill_file(library: String, folder: String, relative: String) -> Result<(), String> {
    background(move || edit::delete_file(Path::new(&library), &folder, &relative, &to_recycle_bin)).await
}

#[tauri::command]
async fn ask_claude(app: AppHandle, prompt: String, system: String, schema: String) -> Result<serde_json::Value, String> {
    // Carpeta vacía y propia: Claude no ve ningún proyecto.
    let cwd = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("ia");
    background(move || claude::ask(&prompt, &system, &schema, &cwd)).await
}

#[tauri::command]
async fn inspect_path(path: String) -> Result<inspect::Inspection, String> {
    background(move || inspect::inspect(Path::new(&path))).await
}

#[tauri::command]
fn personal_skills(app: AppHandle) -> Result<Vec<String>, String> {
    Ok(inspect::personal(&user_home(&app)?))
}

#[tauri::command]
async fn official_validate(app: AppHandle, path: String, folder: String) -> Result<Vec<String>, String> {
    // Carpeta nueva en cada revisión: otra ventana o un proceso anterior puede tener ocupada la de antes.
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e| e.to_string())?.as_nanos();
    let work = app.path().app_cache_dir().map_err(|e| e.to_string())?.join(format!("validar-{stamp}"));
    background(move || {
        let result = inspect::official(Path::new(&path), &folder, &work);
        // Es una copia temporal en la caché: si no se puede borrar, no afecta al resultado.
        let _ = std::fs::remove_dir_all(&work);
        result
    })
    .await
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let base = match std::env::var_os("EASY_AGENTS_HOME") {
                Some(dir) => PathBuf::from(dir).join("datos"),
                None => app.path().app_data_dir()?,
            };
            library::set_meta_base(base.join("niveles"));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            level_dir,
            agent_names,
            list_skills,
            set_tags,
            set_cover,
            set_cover_script,
            remove_cover,
            scan_source,
            import_skills,
            repo_has_skill,
            copy_to_repo,
            export_skill,
            create_skill,
            save_skill,
            delete_skill,
            read_skill_file,
            write_skill_file,
            new_skill_file,
            add_skill_file,
            delete_skill_file,
            ask_claude,
            inspect_path,
            personal_skills,
            official_validate
        ])
        .run(tauri::generate_context!())
        .expect("no se pudo abrir easy-agents");
}
