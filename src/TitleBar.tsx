import { getCurrentWindow } from "@tauri-apps/api/window";

/** Sustituye la barra de Windows: arrastra la ventana y lleva sus tres botones. */
export default function TitleBar() {
  const appWindow = getCurrentWindow();
  return (
    <div className="titlebar" data-tauri-drag-region>
      <button aria-label="Minimizar" title="Minimizar" onClick={() => void appWindow.minimize()}>
        <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0 5h10" /></svg>
      </button>
      <button aria-label="Maximizar o restaurar" title="Maximizar o restaurar" onClick={() => void appWindow.toggleMaximize()}>
        <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M.5.5h9v9h-9z" /></svg>
      </button>
      <button className="close" aria-label="Cerrar" title="Cerrar" onClick={() => void appWindow.close()}>
        <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0 0l10 10M10 0L0 10" /></svg>
      </button>
    </div>
  );
}
