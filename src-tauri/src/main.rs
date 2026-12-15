// Sin consola adicional en Windows en la versión final.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    easy_agents_lib::run()
}
