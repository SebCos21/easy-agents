//! Llamadas a Claude Code instalado. La IA no recibe herramientas ni configuración del usuario:
//! solo lee el texto que se le envía y devuelve datos.

use serde_json::Value;
use std::{
    io::{Read, Write},
    path::Path,
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};

const TIMEOUT: Duration = Duration::from_secs(240);

/// Ejecuta `claude` en `cwd` y devuelve su salida estándar.
pub fn run(args: &[&str], input: &str, cwd: &Path) -> Result<String, String> {
    std::fs::create_dir_all(cwd).map_err(|e| e.to_string())?;
    let mut command = Command::new("claude");
    command
        .args(args)
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // sin ventana de consola
    }
    let mut child = command
        .spawn()
        .map_err(|_| "No se encontró Claude Code. Instálalo y vuelve a intentarlo.".to_string())?;

    let mut stdin = child.stdin.take().ok_or("Sin entrada")?;
    let input = input.to_owned();
    let writer = thread::spawn(move || stdin.write_all(input.as_bytes()));
    let mut stdout = child.stdout.take().ok_or("Sin salida")?;
    let reader = thread::spawn(move || {
        let mut text = String::new();
        stdout.read_to_string(&mut text).map(|_| text)
    });

    let start = Instant::now();
    while child.try_wait().map_err(|e| e.to_string())?.is_none() {
        if start.elapsed() > TIMEOUT {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Claude tardó más de 4 minutos".into());
        }
        thread::sleep(Duration::from_millis(200));
    }
    let _ = writer.join();
    reader
        .join()
        .map_err(|_| "No se pudo leer la respuesta".to_string())?
        .map_err(|e| e.to_string())
}

/// Extrae los datos de la respuesta `--output-format json`.
pub fn parse_answer(output: &str) -> Result<Value, String> {
    let answer: Value = serde_json::from_str(output.trim())
        .map_err(|_| "Claude no devolvió una respuesta legible. Actualiza Claude Code.".to_string())?;
    if answer["is_error"].as_bool() != Some(false) {
        let message = answer["result"].as_str().unwrap_or("error desconocido");
        return Err(if message.contains("/login") {
            "Claude Code no tiene sesión iniciada. Abre una terminal, ejecuta «claude», escribe «/login» y reintenta.".into()
        } else {
            format!("Claude respondió con un error: {message}")
        });
    }
    match &answer["structured_output"] {
        Value::Object(data) => Ok(Value::Object(data.clone())),
        _ => Err("Claude no devolvió los datos pedidos. Inténtalo otra vez.".into()),
    }
}

pub fn ask(prompt: &str, system: &str, schema: &str, cwd: &Path) -> Result<Value, String> {
    let args = [
        "-p",
        "--safe-mode",
        "--tools",
        "",
        "--strict-mcp-config",
        "--no-session-persistence",
        "--model",
        "sonnet",
        "--output-format",
        "json",
        "--system-prompt",
        system,
        "--json-schema",
        schema,
    ];
    parse_answer(&run(&args, prompt, cwd)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_structured_answer() {
        let data = parse_answer(r#"{"is_error":false,"structured_output":{"name":"a"}}"#).unwrap();
        assert_eq!(data["name"], "a");
    }

    #[test]
    fn explains_the_errors() {
        let login = parse_answer(r#"{"is_error":true,"result":"Not logged in · Please run /login"}"#);
        assert!(login.unwrap_err().contains("sesión iniciada"));
        assert!(parse_answer("no es json").is_err());
        assert!(parse_answer(r#"{"is_error":false,"result":"texto"}"#).is_err());
    }
}
