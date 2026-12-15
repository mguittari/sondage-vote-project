import type { RefreshToken, Role, Utilisateur } from "../domain/modele";

export interface UtilisateurRepository {
  parEmail(email: string): Promise<Utilisateur | null>;
  parId(id: string): Promise<Utilisateur | null>;
  enregistrer(u: Utilisateur): Promise<void>;
}

export interface HacheurMotDePasse {
  hacher(motDePasse: string): Promise<string>;
  /** Indique si le mot de passe correspond au hash. */
  verifier(hash: string, motDePasse: string): Promise<boolean>;
}

export interface PolitiqueRoles {
  /** Rôle attribué à l'inscription. */
  roleInitial(email: string): Role;
}

export interface Horloge {
  maintenant(): Date;
}

export interface GenerateurId {
  nouveau(): string;
}

export interface EmetteurJetonAcces {
  /** Émet un jeton d'accès signé. */
  emettre(utilisateur: Pick<Utilisateur, "id" | "role">, maintenant: Date): Promise<string>;
}

export interface FabriqueJetonOpaque {
  /** Crée un jeton : la valeur va au client, l'empreinte en base. */
  nouveau(): { valeur: string; empreinte: string };
  /** Recalcule l'empreinte d'un jeton reçu, pour le retrouver en base. */
  empreinte(valeur: string): string;
}

export interface RefreshTokenRepository {
  enregistrer(jeton: RefreshToken): Promise<void>;
  parEmpreinte(empreinte: string): Promise<RefreshToken | null>;
  /** Atomique : true pour le premier usage, false sinon. */
  marquerUtilise(id: string, maintenant: Date): Promise<boolean>;
  /** Révoque tous les jetons issus de la même connexion. */
  revoquerFamille(familleId: string, maintenant: Date): Promise<void>;
}
