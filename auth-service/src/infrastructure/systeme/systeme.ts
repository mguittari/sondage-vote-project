import { randomUUID } from "node:crypto";
import type { GenerateurId, Horloge, PolitiqueRoles } from "../../application/ports";

export class HorlogeSysteme implements Horloge {
  maintenant() { return new Date(); }
}

export class GenerateurUuid implements GenerateurId {
  nouveau() { return randomUUID(); }
}

export class RolesParConfiguration implements PolitiqueRoles {
  private admins: Set<string>;
  /** `liste` : adresses des admins, séparées par des virgules (ROLES_ADMIN). */
  constructor(liste = "") {
    this.admins = new Set(liste.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));
  }
  /** Admin si l'adresse est dans la liste, membre sinon. */
  roleInitial(email: string) {
    return this.admins.has(email) ? "admin" : "membre";
  }
}
