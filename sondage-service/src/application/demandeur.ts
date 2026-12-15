import { ErreurApplication } from "./erreurs";

export type Role = "membre" | "admin";

/** Utilisateur authentifié qui demande l'action. Les cas d'usage ignorent d'où il vient. */
export interface Demandeur {
  readonly id: string;
  readonly role: Role;
}

/** Le demandeur est connu, mais son rôle ne permet pas l'action. */
export class RoleInsuffisant extends ErreurApplication {
  readonly code = "role-insuffisant";
  constructor(requis: Role) { super(`Action réservée au rôle ${requis}`); }
}
