# easy-agents

Aplicación de escritorio para Windows que reúne tus **skills y agentes de Claude Code** en un catálogo, te ayuda a crearlas y revisarlas, y las copia al repositorio que necesites.

Versión 0.2.4.

## Qué hace

- **Catálogo:** muestra tus skills, con búsqueda, carpetas y filtros por etiqueta y por estado. Las carpetas aparecen como una tarjeta y pueden tener otras dentro; lo que tienen se ve al abrirlas o al buscar.
- **Agentes:** crear, editar, eliminar, subir y exportar, con herramientas, modelo y color.
- **Compartir:** una carpeta o las skills que marques, en un `.zip` con sus etiquetas, carpetas y portadas.
- **Portadas:** un video, GIF o imagen tuyos, o una animación corta generada con IA.
- **Crear y editar:** formulario con todos los campos, obligatorios con asterisco y un botón `?` con un ejemplo en cada uno.
- **Subir:** importa skills y agentes desde un `.zip`, una carpeta o un repositorio (local o URL de GitHub), a Usuario o al proyecto que elijas, y dentro de una carpeta.
- **Sacar:** copia una skill a un repositorio (`.claude/skills/`) o la exporta en `.zip`.
- **Validador:** encuentra los errores habituales de skills y agentes sin gastar nada.
- **IA (opcional):** escribe el borrador de una skill o un agente, los evalúa, diagnostica errores y crea la animación.

## Qué necesitas

| Para | Necesitas |
|---|---|
| Usar la app | Windows 10 u 11 de 64 bits y WebView2 (ya viene en Windows 11 y en casi todos los Windows 10) |
| Funciones de IA y validador oficial | [Claude Code](https://code.claude.com/docs) 2.1.233 o posterior, con sesión iniciada |
| Importar desde una URL de GitHub | [Git](https://git-scm.com/download/win) |

Sin Claude Code, todo lo demás funciona.

## Instalar

Por ahora **no hay un instalador publicado para descargar**: se genera desde el código.

### 1. Instala las herramientas (una sola vez)

- [Node.js](https://nodejs.org) 22.12 o posterior.
- [Rust](https://www.rust-lang.org/tools/install).
- [Build Tools de Visual Studio](https://visualstudio.microsoft.com/visual-cpp-build-tools/), con "Desarrollo para el escritorio con C++".

### 2. Descarga el código y crea el instalador

```powershell
git clone https://github.com/SebCos21/easy-agents.git
```

```powershell
cd easy-agents
```

```powershell
npm install
```

```powershell
npx tauri build
```

La primera vez tarda varios minutos y descarga lo necesario.

### 3. Instala

Abre `src-tauri\target\release\bundle\nsis\easy-agents_0.2.4_x64-setup.exe`. Se instala solo para tu usuario, sin permisos de administrador, y crea accesos en el menú Inicio y el escritorio.

El instalador no está firmado. Si Windows dice "Windows protegió su PC", pulsa "Más información" y "Ejecutar de todas formas", **solo si lo generaste tú o confías en quien te lo dio**.

Para pasárselo a otra persona basta con enviarle ese `.exe`: no necesita Node ni Rust.

## Primeros pasos

En **Skills** y **Agentes** hay dos pestañas, y aparte una sección **Proyectos**:

| Dónde | Carpeta | Para qué sirve |
|---|---|---|
| **Usuario** (pestaña) | `~/.claude/skills/` y `~/.claude/agents/` | Lo que usas siempre, en todos tus proyectos (por ejemplo, `find-skills`). Queda en el disco del sistema |
| **Para proyectos** (pestaña) | La que elijas, por ejemplo `E:\mis-skills` (dentro usa `.claude/skills` y `.claude/agents`) | Tu biblioteca de lo que solo usas al entrar a un proyecto (por ejemplo, las de diseño). Todo lo que subes llega aquí por defecto. Claude **no** la usa hasta que la metes en un proyecto |
| **Proyectos** (sección del menú) | `<proyecto>/.claude/` | Eliges un proyecto, marcas qué skills y agentes de la biblioteca van allí (puedes marcar carpetas enteras) y pulsas **Meter**: se copian solos |

1. La primera vez, en **Para proyectos** pulsa **Elegir carpeta de tus skills para proyectos** y escoge una carpeta en el disco que prefieras (por ejemplo, otro disco con más espacio). Puedes cambiarla con **Cambiar carpeta**; no mueve lo que ya había.
2. Pulsa **+ Nueva skill** o **Subir** para añadir skills a la biblioteca.
3. Cuando entres a un proyecto, ve a **Proyectos**, elige la carpeta del proyecto (**Elegir la carpeta del proyecto** la primera vez), marca lo que necesita y pulsa **Meter**. Si algo ya estaba allí, avisa y pregunta antes de reemplazarlo.

Lo que creas, editas o borras en la pestaña Usuario cambia lo que Claude ve siempre.

## Cómo usar cada parte

| Quiero | Cómo |
|---|---|
| Encontrar una skill | En **Skills**, escribe en el buscador o pulsa una etiqueta |
| Ver qué hace | Haz clic en su tarjeta |
| Ponerle etiquetas o portada | En el detalle. La portada admite MP4, WebM, GIF, PNG, JPG o WebP de hasta 50 MB |
| Usarla en otro proyecto | **Copiar a un repositorio** y elige la carpeta del proyecto |
| Agruparlas | **+ Carpeta**, marca las tarjetas y usa **Mover a…**. Una carpeta puede tener otras dentro (abre la carpeta y pulsa **+ Carpeta aquí dentro**, o escribe `Diseño/ASCII`). Con **Mover carpeta a…** la cambias de sitio con todo lo que tiene. No mueve archivos en disco |
| Copiar o cortar una carpeta (o lo marcado) | Abre la carpeta, pulsa **⋯ → Copiar o cortar…** (o **Copiar o cortar…** en la barra de lo marcado). Eliges si copias o cortas y a dónde va: otra carpeta de aquí, la biblioteca, el usuario o un proyecto, y en qué carpeta queda. Al copiar dentro del mismo sitio la copia se llama «nombre-copia». Cortar a otro nivel lleva lo de aquí a la papelera |
| Compartir varias | **Compartir carpeta** o **Compartir seleccionadas**, y envía el `.zip` |
| Recibir un paquete | **Subir** → **Elegir .zip**, marca lo que quieras e importa |
| Enviar una sola para claude.ai | **Exportar .zip** |
| Crearla | **+ Nueva skill**. Con "Crear con IA" describes lo que quieres y revisas el resultado antes de guardar |
| Editarla o borrarla | **Editar** o **Eliminar** en el detalle. Borrar envía a la papelera |
| Traer skills | **Subir**: elige el destino (Usuario o un proyecto), luego `.zip`, carpeta o URL. Marca las que quieras (**Marcar todas** / **Ninguna**), elige la carpeta donde quedan e importa |
| Por qué alguna no viene marcada | Debajo lo dice: ya existe en el destino, el nombre se repite o el `.md` no parece un agente. Los avisos ⚠ no impiden importar |
| Saber por qué falla | **Validador** → Validar. Para un diagnóstico, describe el problema y pulsa **Diagnosticar** |

## Agentes

Un agente es un archivo `.md` en `~/.claude/agents/` (Usuario) o `<proyecto>/.claude/agents/` (Proyecto). Si se llama igual en los dos niveles, **gana el de Proyecto** (al revés que en las skills).

- En **Agentes** → **+ Nuevo agente** rellenas nombre, descripción e indicación del sistema (con asterisco) y eliges herramientas, modelo y color.
- Sin marcar herramientas, el agente hereda todas. Dale solo las que necesite.
- El color no se repite dentro de una carpeta.
- "Que Claude lo use sin pedirlo" añade "Use proactively" a la descripción.
- Las carpetas y el compartir funcionan como en las skills. **Subir** recibe `.zip`, `.md`, carpetas y repositorios, y muestra skills y agentes juntos.
- Los agentes integrados (Explore, Plan y general-purpose) no se editan.
- **Crear con IA** rellena el formulario y la indicación; revisas y guardas. No añade `hooks`, servidores MCP ni `bypassPermissions` si no los pides.
- **Validador** → **Agentes**: avisa de campos mal escritos, herramientas, modelo o color no válidos, nombres repetidos, color repetido en la carpeta, falta de formato de salida y otros hábitos que hacen rendir peor al agente. La IA puede evaluarlo o diagnosticar un problema.

## La IA y tu privacidad

- La IA solo actúa cuando pulsas su botón.
- Usa **tu** Claude Code y **tu** cupo. No hace falta clave de API.
- Se envía a Claude el texto de la skill y lo que escribas. Para evaluar y diagnosticar, también los nombres y descripciones de tus otras skills. No envíes nada que no quieras compartir con el servicio.
- Claude se ejecuta sin herramientas: no edita archivos ni ejecuta comandos.

Para iniciar sesión, abre una terminal, ejecuta `claude` y escribe `/login`.

## Seguridad

Una skill de otra persona puede traer scripts y permisos. La app nunca ejecuta nada de una skill y avisa de lo que conviene revisar, pero **Claude sí podrá usarlos cuando la copies a un proyecto**: lee la skill antes.

## Dónde se guarda todo

- Las skills, en las carpetas `.claude/skills` de cada nivel, como carpetas normales.
- Las etiquetas y portadas, en los datos de la app (`%APPDATA%`), fuera de tus proyectos. No viajan al copiar una skill.
- La app no tiene cuentas, servidor propio ni estadísticas.

## Problemas frecuentes

| Problema | Solución |
|---|---|
| "Claude Code no tiene sesión iniciada" | Ejecuta `claude`, escribe `/login` y reintenta |
| "No se encontró Claude Code" | Instálalo y vuelve a abrir la app |
| No importa desde una URL | Instala Git y usa una dirección que empiece por `https://` |
| Una skill no aparece en el catálogo | Comprueba que estás en el nivel correcto. El archivo debe llamarse exactamente `SKILL.md` y estar dentro de su propia subcarpeta |

## Desinstalar

Desde **Configuración → Aplicaciones** de Windows. Tus skills no se borran.

## Desarrollo

Tauri 2, React, TypeScript y Vite; la parte nativa en Rust.

```powershell
npm run tauri dev
```

```powershell
npm test
```

```powershell
cargo test --manifest-path src-tauri/Cargo.toml
```
