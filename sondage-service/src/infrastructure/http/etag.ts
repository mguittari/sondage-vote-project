import { createHash } from "node:crypto";

/** ETag fort calculé à partir de la représentation envoyée : même contenu, même ETag. */
export function calculerEtag(corps: string): string {
  return `"${createHash("sha256").update(corps).digest("base64url").slice(0, 27)}"`;
}

/** If-None-Match peut lister plusieurs ETags, ou « * » ; la comparaison est faible (RFC 9110). */
export function etagCorrespond(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false;
  const sansFaible = (valeur: string) => valeur.trim().replace(/^W\//, "");
  return ifNoneMatch.split(",").some(valeur => valeur.trim() === "*" || sansFaible(valeur) === etag);
}
