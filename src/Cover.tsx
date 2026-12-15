import { convertFileSrc } from "@tauri-apps/api/core";
import { parseScript } from "./lib/ai";
import type { Cover as CoverData } from "./lib/skills";
import Scene from "./Scene";

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Portada en video o imagen. En el catálogo, el video se reproduce al pasar el cursor. */
export default function Cover({ cover, player = false }: { cover: CoverData; player?: boolean }) {
  if (cover.script != null) {
    const lines = parseScript(cover.script);
    return lines.length > 0 ? <Scene lines={lines} player={player} /> : null;
  }
  const src = `${convertFileSrc(cover.path)}?v=${cover.version}`;
  if (!/\.(mp4|webm)$/i.test(cover.path)) return <img className="cover" src={src} alt="" />;
  return (
    <video
      key={src}
      className="cover"
      src={src}
      muted
      loop
      playsInline
      preload="metadata"
      controls={player}
      autoPlay={player && !reducedMotion()}
    />
  );
}

/** Reproduce o detiene el video de la tarjeta sobre la que está el cursor o el foco. */
export function playCover(card: HTMLElement, play: boolean) {
  const video = card.querySelector("video");
  if (!video) return;
  if (!play) video.pause();
  else if (!reducedMotion()) void video.play().catch(() => {});
}
