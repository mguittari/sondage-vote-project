export abstract class ErreurAuth extends Error {
  abstract readonly code: string;
}

export class EmailInvalide extends ErreurAuth {
  readonly code = "email-invalide";
  constructor(valeur: string) { super(`Adresse e-mail invalide : ${valeur}`); }
}

export class EmailDejaUtilise extends ErreurAuth {
  readonly code = "email-deja-utilise";
  constructor() { super("Adresse e-mail déjà utilisée"); }
}

export class IdentifiantsInvalides extends ErreurAuth {
  readonly code = "identifiants-invalides";
  // Volontairement vague : ne dit pas lequel des deux est faux.
  constructor() { super("E-mail ou mot de passe incorrect"); }
}

export class RefreshInvalide extends ErreurAuth {
  readonly code = "refresh-invalide";
  constructor() { super("Refresh token invalide"); }
}

export class ReutilisationDetectee extends ErreurAuth {
  readonly code = "reutilisation-detectee";
  constructor() { super("Refresh token déjà utilisé"); }
}

export type Role = "membre" | "admin";

export class Email {
  private constructor(readonly valeur: string) {}
  /** Normalise et valide une saisie, ou lève `EmailInvalide`. */
  static de(brut: string): Email {
    const v = brut.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new EmailInvalide(brut);
    return new Email(v);
  }
}

export interface Utilisateur {
  readonly id: string;
  readonly email: Email;
  readonly hashMotDePasse: string;
  readonly role: Role;
}

export interface RefreshToken {
  readonly id: string;
  readonly familleId: string;
  readonly utilisateurId: string;
  // La valeur brute n'est jamais stockée.
  readonly empreinte: string;
  readonly expireLe: Date;
  readonly utiliseLe: Date | null;
  readonly revoqueLe: Date | null;
}

/** Vrai si le jeton n'est ni révoqué ni expiré. */
export function estUtilisable(jeton: RefreshToken, maintenant: Date): boolean {
  // `utiliseLe` se traite à part : un jeton déjà utilisé révoque sa famille.
  return !jeton.revoqueLe && maintenant < jeton.expireLe;
}
