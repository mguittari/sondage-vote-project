import {
  Email,
  EmailDejaUtilise,
  estUtilisable,
  IdentifiantsInvalides,
  RefreshInvalide,
  ReutilisationDetectee,
  type Utilisateur,
} from "../domain/modele";
import type {
  EmetteurJetonAcces,
  FabriqueJetonOpaque,
  GenerateurId,
  HacheurMotDePasse,
  Horloge,
  PolitiqueRoles,
  RefreshTokenRepository,
  UtilisateurRepository,
} from "./ports";

const DUREE_REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

export class Inscrire {
  constructor(
    private utilisateurs: UtilisateurRepository,
    private hacheur: HacheurMotDePasse,
    private ids: GenerateurId,
    private roles: PolitiqueRoles,
  ) { }

  /** Crée un compte, si l'e-mail est valide et libre. */
  async executer(c: { email: string; motDePasse: string }): Promise<Utilisateur> {
    const email = Email.de(c.email);
    if (await this.utilisateurs.parEmail(email.valeur)) throw new EmailDejaUtilise();
    const utilisateur: Utilisateur = {
      id: this.ids.nouveau(),
      email,
      hashMotDePasse: await this.hacheur.hacher(c.motDePasse),
      role: this.roles.roleInitial(email.valeur),
    };
    await this.utilisateurs.enregistrer(utilisateur);
    return utilisateur;
  }
}

export class DelivreurJetons {
  constructor(
    private emetteur: EmetteurJetonAcces,
    private opaques: FabriqueJetonOpaque,
    private refresh: RefreshTokenRepository,
    private ids: GenerateurId,
  ) { }

  /** Émet les deux jetons et stocke l'empreinte du refresh token. */
  async delivrer(utilisateur: Utilisateur, familleId: string, maintenant: Date) {
    const jetonAcces = await this.emetteur.emettre(utilisateur, maintenant);
    const opaque = this.opaques.nouveau();
    await this.refresh.enregistrer({
      id: this.ids.nouveau(),
      familleId,
      utilisateurId: utilisateur.id,
      empreinte: opaque.empreinte,
      expireLe: new Date(maintenant.getTime() + DUREE_REFRESH_MS),
      utiliseLe: null,
      revoqueLe: null,
    });
    return { jetonAcces, refreshToken: opaque.valeur };
  }
}

export class Connecter {
  constructor(
    private utilisateurs: UtilisateurRepository,
    private hacheur: HacheurMotDePasse,
    private jetons: DelivreurJetons,
    private ids: GenerateurId,
    private horloge: Horloge,
  ) { }

  /** Vérifie les identifiants, puis délivre les deux jetons. */
  async executer(c: { email: string; motDePasse: string }) {
    const utilisateur = await this.utilisateurs.parEmail(Email.de(c.email).valeur);
    if (!utilisateur) {
      // Même durée que pour un compte existant, pour ne pas révéler que l'e-mail est inconnu.
      await this.hacheur.hacher(c.motDePasse);
      throw new IdentifiantsInvalides();
    }
    if (!(await this.hacheur.verifier(utilisateur.hashMotDePasse, c.motDePasse))) {
      throw new IdentifiantsInvalides();
    }

    // Nouvel identifiant de famille : chaque connexion ouvre la sienne.
    return this.jetons.delivrer(utilisateur, this.ids.nouveau(), this.horloge.maintenant());
  }
}

export class Rafraichir {
  constructor(
    private utilisateurs: UtilisateurRepository,
    private opaques: FabriqueJetonOpaque,
    private refresh: RefreshTokenRepository,
    private jetons: DelivreurJetons,
    private horloge: Horloge,
  ) { }

  /** Échange un refresh token contre deux nouveaux jetons (rotation). */
  async executer(refreshToken: string) {
    const maintenant = this.horloge.maintenant();
    const jeton = await this.refresh.parEmpreinte(this.opaques.empreinte(refreshToken));
    if (!jeton || !estUtilisable(jeton, maintenant)) throw new RefreshInvalide();

    // Un second usage signifie que le jeton a fuité : on révoque toute la famille.
    if (!(await this.refresh.marquerUtilise(jeton.id, maintenant))) {
      await this.refresh.revoquerFamille(jeton.familleId, maintenant);
      throw new ReutilisationDetectee();
    }

    // Relu à chaque fois, pour que le nouveau jeton d'accès porte le rôle actuel.
    const utilisateur = await this.utilisateurs.parId(jeton.utilisateurId);
    if (!utilisateur) throw new RefreshInvalide();
    return this.jetons.delivrer(utilisateur, jeton.familleId, maintenant);
  }
}

export class Deconnecter {
  constructor(
    private opaques: FabriqueJetonOpaque,
    private refresh: RefreshTokenRepository,
    private horloge: Horloge,
  ) { }

  /** Ferme la session en révoquant la famille du jeton. */
  async executer(refreshToken: string): Promise<void> {
    const jeton = await this.refresh.parEmpreinte(this.opaques.empreinte(refreshToken));
    // Un jeton inconnu est ignoré. Le jeton d'accès déjà émis reste valable jusqu'à son expiration.
    if (jeton) await this.refresh.revoquerFamille(jeton.familleId, this.horloge.maintenant());
  }
}
