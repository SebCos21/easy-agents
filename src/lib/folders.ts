/** Carpetas dentro de carpetas: una carpeta es una ruta de nombres separados por «/», como «Diseño/Emil». */
export const SEP = "/";

export const leaf = (path: string) => path.split(SEP).pop() ?? path;

export const parentOf = (path: string) => (path.includes(SEP) ? path.slice(0, path.lastIndexOf(SEP)) : "");

/** `path` es `folder` o está dentro de ella. */
export const under = (path: string, folder: string) => path === folder || path.startsWith(folder + SEP);

/** Las carpetas que están directamente dentro de `parent` («» es la raíz). */
export const childrenOf = (names: string[], parent: string) => names.filter((n) => parentOf(n) === parent);

/** Cuántas skills o agentes hay en la carpeta y en las que tiene dentro. */
export const countIn = (items: Record<string, string>, folder: string) => Object.values(items).filter((f) => under(f, folder)).length;

/** Lo que está dentro de la carpeta o de sus subcarpetas. */
export const membersOf = (items: Record<string, string>, folder: string) => Object.keys(items).filter((k) => under(items[k], folder));

export const pretty = (path: string) => path.split(SEP).join(" / ");

/** Ruta completa de una carpeta nueva o renombrada dentro de `parent`. */
export const join = (parent: string, name: string) => (parent ? `${parent}${SEP}${name.trim()}` : name.trim());

/** A dónde se puede mover una carpeta: no a sí misma, a las suyas ni donde ya está. */
export const moveTargets = (names: string[], from: string) => names.filter((n) => !under(n, from) && n !== parentOf(from));
