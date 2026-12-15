# easy-agents

Aplicación de escritorio para tener tus skills de Claude Code en un catálogo. En desarrollo.

Hace: listar, buscar, filtrar por etiqueta, ver el detalle, poner portadas, crear, editar y eliminar skills y sus archivos de apoyo, importar skills de una carpeta o repositorio, copiarlas a un repositorio y exportarlas en `.zip`. También las valida (reglas propias y `claude plugin validate`) y puede escribir un borrador, evaluar y diagnosticar skills y crear portadas animadas con tu Claude Code (necesita sesión iniciada). Para descargar repositorios necesita `git`. Etiquetas y portadas se guardan en `.easy-agents/` dentro de tu biblioteca, no dentro de las skills.

## Requisitos

Node, Rust, las herramientas de compilación de Visual Studio y WebView2.

## Uso

```
npm install
npm run tauri dev
```

## Pruebas

```
npm test
cargo test --manifest-path src-tauri/Cargo.toml
```
